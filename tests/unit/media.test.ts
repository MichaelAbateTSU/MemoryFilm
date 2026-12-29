import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeWav, findPauses, parseWav, trimSilence } from '@memoryfilm/services';
import { normalizePhoto, takenAt } from '../../apps/worker/src/media/photo.ts';

let dir: string;
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'mf-test-')); });
afterAll(() => rm(dir, { recursive: true, force: true }));

const file = async (name: string, data: Buffer) => {
  await writeFile(path.join(dir, name), data);
  return path.join(dir, name);
};
/** Red on the left half and blue on the right, so orientation can be checked. */
const halves = (w: number, h: number) => {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[(y * w + x) * 3 + (x < w / 2 ? 0 : 2)] = 255;
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } });
};

describe('photos', () => {
  it('turns a rotated phone photo upright and removes location data', async () => {
    const input = await halves(1600, 1200).withExif({ IFD0: { Make: 'Phone' }, IFD2: { DateTimeOriginal: '2019:07:04 18:30:00' }, IFD3: { GPSLatitudeRef: 'N' } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const r = await normalizePhoto(await file('rotated.jpg', input), dir);
    expect([r.width, r.height]).toEqual([1200, 1600]);
    const out = await readFile(path.join(dir, 'display.jpg'));
    const meta = await sharp(out).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(data[(100 * info.width + 600) * 3]!).toBeGreaterThan(200);
    expect(data[(1500 * info.width + 600) * 3 + 2]!).toBeGreaterThan(200);
  });
  it('reads the date taken without trusting the file name', async () => {
    const input = await halves(100, 100).withExif({ IFD0: { DateTime: '2021:01:02 03:04:05' }, IFD2: { DateTimeOriginal: '2019:07:04 18:30:00' } }).jpeg().toBuffer();
    expect(takenAt(input)).toBe('2019-07-04T18:30:00.000Z');
    expect(takenAt(Buffer.from('nothing here'))).toBeNull();
  });
  it('decodes HEIC', async () => {
    const r = await normalizePhoto(path.resolve('tests/fixtures/photos/portrait.heic'), dir);
    expect([r.width, r.height]).toEqual([900, 1200]);
    expect((await sharp(path.join(dir, 'display.jpg')).stats()).channels[0]!.stdev).toBeGreaterThan(20);
  });
  it('warns about small scans and panoramas but accepts them', async () => {
    const small = await normalizePhoto(await file('small.png', await halves(500, 400).png().toBuffer()), dir);
    expect(small.warnings).toEqual(['low_resolution']);
    const wide = await normalizePhoto(await file('wide.webp', await halves(3000, 700).webp().toBuffer()), dir);
    expect(wide.warnings).toEqual(['panorama']);
  });
  it('rejects disguised, damaged and oversized files with a reason', async () => {
    const reject = async (name: string, data: Buffer) => normalizePhoto(await file(name, data), dir).then(() => 'accepted', (e: { code: string }) => e.code);
    expect(await reject('page.jpg', Buffer.from('<html><script>alert(1)</script></html>'))).toBe('unsupported');
    expect(await reject('drawing.jpg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).toBe('unsupported');
    const good = await halves(1200, 900).jpeg().toBuffer();
    expect(await reject('cut.jpg', good.subarray(0, 3000))).toBe('corrupt');
    const bomb = await sharp({ create: { width: 9000, height: 6000, channels: 3, background: '#fff' }, limitInputPixels: false }).png().toBuffer();
    expect(await reject('bomb.png', bomb)).toBe('too_many_pixels');
    const heic = await readFile('tests/fixtures/photos/portrait.heic');
    expect(await reject('cut.heic', heic.subarray(0, 900))).toBe('corrupt');
  });
});

describe('speech audio', () => {
  const tone = (seconds: number) => Int16Array.from({ length: seconds * 24000 }, (_, i) => Math.sin(i / 10) * 9000);
  const join = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((p) => [...p]));
  const quiet = (s: number) => new Int16Array(s * 24000);
  it('survives a round trip and refuses other formats', () => {
    const pcm = { samples: tone(0.5), sampleRate: 24000 };
    expect(parseWav(encodeWav(pcm))).toEqual(pcm);
    const stereo = encodeWav(pcm);
    stereo.writeUInt16LE(2, 22);
    expect(() => parseWav(stereo)).toThrow();
    expect(() => parseWav(Buffer.from('not audio'))).toThrow();
  });
  it('trims dead air at the ends and finds the pause in the middle', () => {
    const pcm = trimSilence({ samples: join(quiet(1), tone(1), quiet(0.5), tone(1), quiet(1)), sampleRate: 24000 });
    expect(pcm.samples.length / 24000).toBeCloseTo(2.6, 1);
    const pauses = findPauses(pcm);
    expect(pauses).toHaveLength(1);
    expect(pauses[0]!.length).toBeCloseTo(0.5, 1);
  });
});
