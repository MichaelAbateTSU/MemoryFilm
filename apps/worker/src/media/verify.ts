import type { Manifest } from '@memoryfilm/contracts';
import { run } from './process.ts';

export class BadExport extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'BadExport';
  }
}

export type VerifiedFile = { seconds: number; width: number; height: number; loudness: number | null };

/** Nothing is delivered until the finished file passes every check here. */
export async function verifyExport(file: string, manifest: Manifest): Promise<VerifiedFile> {
  const probe = JSON.parse(
    (await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])).stdout,
  ) as { streams: Record<string, string | number>[]; format: { duration: string; format_name: string } };
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  const expected = manifest.durationInFrames / manifest.fps;
  if (!probe.format.format_name.includes('mp4')) throw new BadExport('container');
  if (video?.codec_name !== 'h264' || video.pix_fmt !== 'yuv420p') throw new BadExport('video_codec');
  if (audio?.codec_name !== 'aac' || audio.channels !== 2) throw new BadExport('audio_codec');
  if (video.width !== manifest.width || video.height !== manifest.height) throw new BadExport('dimensions');
  if (Math.abs(Number(video.duration) - expected) > 2 / manifest.fps) throw new BadExport('duration');
  if (Math.abs(Number(audio.duration) - expected) > 0.15) throw new BadExport('audio_duration');

  // One full decode catches truncated data and measures sound and blank frames on the way.
  const { stderr } = await run('ffmpeg', [
    '-hide_banner', '-nostats', '-xerror', '-i', file,
    '-vf', 'scale=320:-2,blackdetect=d=0.4:pix_th=0.01:pic_th=0.995', '-af', 'ebur128=framelog=verbose', '-f', 'null', '-',
  ], { timeoutMs: 300_000 }).catch(() => {
    throw new BadExport('decode');
  });
  // Only pure black counts, because night photos are dark and the backdrop behind a whole photo never is.
  // A photo that fills the screen could honestly be black, so those shots are not judged.
  const filled = manifest.scenes.flatMap((s) => s.photos).filter((p) => p.fit === 'fill');
  for (const m of stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)) {
    const [from, to] = [Number(m[1]) * manifest.fps, Number(m[2]) * manifest.fps];
    if (from / manifest.fps < expected - 2 && !filled.some((p) => p.from < to && p.from + p.duration + p.hold > from)) throw new BadExport('blank_frames');
  }
  const measured = [...stderr.matchAll(/I:\s+(-?[\d.]+|-inf) LUFS/g)].at(-1)?.[1];
  const loudness = measured && measured !== '-inf' && Number(measured) > -69 ? Number(measured) : null;
  const audible = manifest.music !== null || (manifest.narration.length > 0 && !manifest.speech?.demo);
  if (audible && (loudness === null || loudness < -30)) throw new BadExport('silent');
  return { seconds: Number(video.duration), width: Number(video.width), height: Number(video.height), loudness };
}
