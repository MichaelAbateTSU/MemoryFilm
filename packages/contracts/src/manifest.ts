import { z } from 'zod';
import { BeatSchema, TrackSchema } from './draft.ts';

export const MANIFEST_VERSION = 1;
export const TEMPLATE = 'heirloom@1';
export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const MIN_FRAMES = 45 * FPS;
export const MAX_FRAMES = 120 * FPS;

const frame = z.number().int().nonnegative();
const span = z.number().int().positive();

export const PhotoShotSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  digest: z.string(),
  from: frame,
  duration: span,
  /** Extra frames the picture stays underneath the next dissolve. */
  hold: frame,
  /** Frames of dissolve at the start. Zero is a cut. */
  dissolve: frame,
  width: span,
  height: span,
  fit: z.enum(['whole', 'fill']),
  focal: z.object({ x: z.number(), y: z.number() }),
  zoom: z.object({ from: z.number().min(1).max(1.05), to: z.number().min(1).max(1.05) }),
});
export type PhotoShot = z.infer<typeof PhotoShotSchema>;

export const SceneSchema = z.object({
  id: z.string(),
  kind: z.enum(['cover', 'beat', 'closing']),
  beat: BeatSchema.nullable(),
  from: frame,
  duration: span,
  photos: z.array(PhotoShotSchema),
});
export type Scene = z.infer<typeof SceneSchema>;

export const NarrationCueSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  digest: z.string(),
  from: frame,
  duration: span,
  durationSamples: span,
  sampleRate: span,
});

export const CaptionSchema = z.object({ from: frame, duration: span, text: z.string() });
export type Caption = z.infer<typeof CaptionSchema>;

export const ManifestSchema = z
  .object({
    version: z.literal(MANIFEST_VERSION),
    template: z.literal(TEMPLATE),
    fps: z.literal(FPS),
    width: z.literal(WIDTH),
    height: z.literal(HEIGHT),
    durationInFrames: z.number().int().min(MIN_FRAMES).max(MAX_FRAMES),
    title: z.string(),
    dedication: z.object({ text: z.string(), from: frame, duration: span }),
    scenes: z.array(SceneSchema).min(2),
    narration: z.array(NarrationCueSchema),
    captions: z.array(CaptionSchema),
    captionStyle: z.enum(['subtitle', 'card', 'off']),
    music: z
      .object({
        track: TrackSchema,
        license: z.string(),
        /** Piecewise linear volume envelope. */
        envelope: z.array(z.object({ frame, volume: z.number().min(0).max(1) })).min(2),
      })
      .nullable(),
    speech: z.object({ engine: z.string(), voice: z.string(), demo: z.boolean() }).nullable(),
  })
  .superRefine((m, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    let cursor = 0;
    for (const scene of m.scenes) {
      if (scene.from !== cursor) fail(`scene ${scene.id} starts at ${scene.from}, expected ${cursor}`);
      cursor = scene.from + scene.duration;
    }
    if (cursor !== m.durationInFrames) fail(`scenes cover ${cursor} of ${m.durationInFrames} frames`);

    let shotCursor = 0;
    for (const shot of m.scenes.flatMap((s) => s.photos)) {
      if (shot.from !== shotCursor) fail(`shot ${shot.id} starts at ${shot.from}, expected ${shotCursor}`);
      shotCursor = shot.from + shot.duration;
    }
    if (shotCursor !== m.durationInFrames) fail('pictures leave blank frames');

    let voiceCursor = 0;
    for (const cue of m.narration) {
      if (cue.from < voiceCursor) fail(`narration ${cue.id} overlaps the previous paragraph`);
      if (cue.duration < Math.ceil((cue.durationSamples / cue.sampleRate) * m.fps)) fail(`narration ${cue.id} is clipped`);
      voiceCursor = cue.from + cue.duration;
    }
    if (voiceCursor > m.durationInFrames) fail('narration runs past the end');

    let captionCursor = 0;
    for (const cap of m.captions) {
      if (cap.from < captionCursor) fail('captions overlap');
      captionCursor = cap.from + cap.duration;
    }
    if (captionCursor > m.durationInFrames) fail('captions run past the end');
    if (m.dedication.from + m.dedication.duration > m.durationInFrames) fail('dedication runs past the end');
  });
export type Manifest = z.infer<typeof ManifestSchema>;

/** Assets the manifest needs before it can play. */
export function manifestAssetIds(m: Manifest): { photos: string[]; narration: string[] } {
  return {
    photos: [...new Set(m.scenes.flatMap((s) => s.photos.map((p) => p.assetId)))],
    narration: [...new Set(m.narration.map((n) => n.assetId))],
  };
}

/** Temporary URLs, resolved at playback or render time and never stored. */
export type MediaUrls = {
  photos: Record<string, { image: string; backdrop: string }>;
  narration: Record<string, string>;
  /** Directory that serves /fonts and /music. */
  staticBase: string;
};
