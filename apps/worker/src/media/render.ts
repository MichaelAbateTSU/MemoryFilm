import { copyFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { makeCancelSignal, renderMedia, selectComposition } from '@remotion/renderer';
import type { Manifest } from '@memoryfilm/contracts';
import type { FilmProps } from '@memoryfilm/film/composition';
import { run } from './process.ts';
import { serveDirs } from './assets-server.ts';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const STATIC_DIR = path.join(repo, 'apps/web/public/film');

let bundled: Promise<string> | null = null;
/** Building the composition takes seconds, so a worker does it once. */
export function filmBundle(): Promise<string> {
  bundled ??= bundle({
    entryPoint: path.join(repo, 'packages/film/src/composition/entry.tsx'),
    outDir: path.join(tmpdir(), `memoryfilm-bundle-${process.pid}`),
    publicDir: null,
    // The production image is read-only to this user, and each worker bundles only once.
    enableCaching: process.env.NODE_ENV !== 'production',
    webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, extensionAlias: { '.js': ['.js', '.ts', '.tsx'] } } }),
  });
  bundled.catch(() => (bundled = null));
  return bundled;
}
export const removeBundle = () => rm(path.join(tmpdir(), `memoryfilm-bundle-${process.pid}`), { recursive: true, force: true });

/** Two passes so quiet and loud stories both land near -16 LUFS without audible pumping. */
async function masterAudio(input: string, output: string, comment: string, signal?: AbortSignal) {
  const target = 'loudnorm=I=-16:TP=-1.5:LRA=11';
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', input, '-vn', '-af', `${target}:print_format=json`, '-f', 'null', '-'], { signal });
  const stats = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)) as Record<string, string>;
  const audible = Number.isFinite(Number(stats.input_i)) && Number(stats.input_i) > -60;
  const filter = `${target}:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true`;
  await run('ffmpeg', [
    '-v', 'error', '-y', '-i', input, '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    ...(audible ? ['-af', filter] : []), '-map_metadata', '-1', '-metadata', `comment=${comment}`, '-movflags', '+faststart', output,
  ], { signal });
}

export type RenderInput = {
  manifest: Manifest;
  /** Holds photos/<assetId>/{display,backdrop}.jpg and narration/<assetId>.wav */
  mediaDir: string;
  output: string;
  scratch: string;
  watermark?: boolean;
  browser?: string;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
};

export async function renderFilm(input: RenderInput): Promise<void> {
  const { manifest, scratch } = input;
  const serveUrl = await filmBundle();
  const server = await serveDirs({ media: input.mediaDir, film: STATIC_DIR });
  try {
    const inputProps: FilmProps = {
      manifest,
      watermark: input.watermark ?? false,
      urls: {
        photos: Object.fromEntries(manifest.scenes.flatMap((s) => s.photos).map((p) => [p.assetId, {
          image: `${server.base}/media/photos/${p.assetId}/display.jpg`, backdrop: `${server.base}/media/photos/${p.assetId}/backdrop.jpg`,
        }])),
        narration: Object.fromEntries(manifest.narration.map((n) => [n.assetId, `${server.base}/media/narration/${n.assetId}.wav`])),
        staticBase: `${server.base}/film`,
      },
    };
    const browser = {
      browserExecutable: input.browser ?? null,
      chromeMode: input.browser && !/headless[-_]shell/.test(input.browser) ? ('chrome-for-testing' as const) : ('headless-shell' as const),
      logLevel: 'error' as const,
    };
    const composition = await selectComposition({ serveUrl, id: 'MemoryFilm', inputProps, ...browser });
    const { cancelSignal, cancel } = makeCancelSignal();
    input.signal?.addEventListener('abort', cancel, { once: true });
    const raw = path.join(scratch, 'raw.mp4');
    await renderMedia({
      composition, serveUrl, inputProps, ...browser, outputLocation: raw, cancelSignal,
      codec: 'h264', audioCodec: 'aac', pixelFormat: 'yuv420p', crf: 19, x264Preset: 'veryfast', imageFormat: 'jpeg', jpegQuality: 92,
      enforceAudioTrack: true, colorSpace: 'bt709', concurrency: Math.max(1, Math.min(4, availableParallelism())),
      timeoutInMilliseconds: 60_000, onProgress: ({ progress }) => input.onProgress?.(progress),
    });
    const mastered = path.join(scratch, 'mastered.mp4');
    // Readable by software, so the voice can always be told apart from a recording of a person.
    await masterAudio(raw, mastered, manifest.narration.length ? 'The narration in this film is a computer-generated voice. Made with MemoryFilm.' : 'Made with MemoryFilm.', input.signal);
    await copyFile(mastered, input.output);
  } finally {
    await server.close();
  }
}
