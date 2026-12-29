import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Sharp } from 'sharp';
import { LIMITS } from '@memoryfilm/contracts';

export class PhotoRejected extends Error {
  constructor(readonly code: 'unsupported' | 'corrupt' | 'too_many_pixels' | 'too_small') {
    super(code);
  }
}

export type PhotoResult = { digest: string; width: number; height: number; warnings: string[]; takenAt: string | null };

/** Trusts the bytes, never the file name or the browser's content type. */
export function sniff(head: Buffer): 'jpeg' | 'png' | 'webp' | 'heic' | null {
  if (head.length < 12) return null;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (head.toString('latin1', 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(head.toString('latin1', 8, 12))) return 'heic';
  return null;
}

/** The earliest date in the EXIF block. EXIF text is stored uncompressed in every format we accept. */
export function takenAt(input: Buffer): string | null {
  const at = input.indexOf('Exif\0\0', 0, 'latin1');
  if (at === -1) return null;
  const dates = [...input.toString('latin1', at, at + 65536).matchAll(/((?:19|20)\d\d):([01]\d):([0-3]\d) ([0-2]\d:[0-5]\d:[0-5]\d)/g)]
    .map((m) => new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}Z`))
    .filter((d) => !Number.isNaN(d.getTime()));
  return dates.length ? new Date(Math.min(...dates.map(Number))).toISOString() : null;
}

type HeicImage = { width: number; height: number; decode(): Promise<{ width: number; height: number; data: Uint8ClampedArray }> };

async function openImage(input: Buffer): Promise<Sharp> {
  const kind = sniff(input);
  if (!kind) throw new PhotoRejected('unsupported');
  if (kind !== 'heic') return sharp(input, { limitInputPixels: LIMITS.maxPixels, failOn: 'error', sequentialRead: true });
  // libheif applies the rotation stored in the container, so EXIF orientation must not be applied again.
  // @ts-expect-error heic-decode ships no types
  const { default: heic } = (await import('heic-decode')) as unknown as {
    default: { all(o: { buffer: Buffer }): Promise<HeicImage[] & { dispose?(): void }> };
  };
  const images = await heic.all({ buffer: input });
  const first = images[0];
  if (!first) throw new PhotoRejected('corrupt');
  if (first.width * first.height > LIMITS.maxPixels) throw new PhotoRejected('too_many_pixels');
  const { width, height, data } = await first.decode();
  images.dispose?.();
  return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } });
}

/** Produces upright sRGB copies with all metadata, including GPS, removed. */
export async function normalizePhoto(file: string, outDir: string): Promise<PhotoResult> {
  const input = await readFile(file);
  try {
    const source = await openImage(input);
    const upright = await source
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .toColorspace('srgb')
      .resize(2560, 2560, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
      .toBuffer({ resolveWithObject: true });
    const { width, height } = upright.info;
    if (Math.min(width, height) < 64) throw new PhotoRejected('too_small');
    const from = () => sharp(upright.data);
    await writeFile(path.join(outDir, 'display.jpg'), upright.data);
    await from().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(path.join(outDir, 'preview.jpg'));
    await from().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toFile(path.join(outDir, 'thumb.jpg'));
    // Blurring once here is far cheaper than blurring every frame in the browser.
    await from().resize(480, 270, { fit: 'cover' }).blur(16).modulate({ saturation: 0.85 }).jpeg({ quality: 80 }).toFile(path.join(outDir, 'backdrop.jpg'));

    const warnings: string[] = [];
    if (Math.max(width, height) < 1000) warnings.push('low_resolution');
    if (Math.max(width / height, height / width) > 2.4) warnings.push('panorama');
    return { digest: createHash('sha256').update(input).digest('hex'), width, height, warnings, takenAt: takenAt(input) };
  } catch (e) {
    if (e instanceof PhotoRejected) throw e;
    if (/pixel limit/i.test(String((e as Error).message))) throw new PhotoRejected('too_many_pixels');
    throw new PhotoRejected('corrupt');
  }
}

export const DERIVATIVES = ['display', 'preview', 'thumb', 'backdrop'] as const;
