import {
  BEATS, FPS, HEIGHT, MANIFEST_VERSION, MAX_FRAMES, MIN_FRAMES, ManifestSchema, TEMPLATE, TRACKS, WIDTH,
} from '@memoryfilm/contracts';
import type { Beat, Caption, Draft, Manifest, PhotoChoice, PhotoShot, Scene } from '@memoryfilm/contracts';
import { captionPhrases, timeCaptions } from './captions.ts';

export type Clip = {
  assetId: string;
  digest: string;
  durationSamples: number;
  sampleRate: number;
  pauses?: { at: number; length: number }[];
};
export type ClipKey = Beat | 'closing';

export type CompileInput = {
  draft: Draft;
  photos: Record<string, { digest: string; width: number; height: number }>;
  clips: Partial<Record<ClipKey, Clip>>;
  speech: Manifest['speech'];
  /** Shortest acceptable film. The remaining time is given to pictures and music. */
  minFrames?: number;
};

export type TimelineErrorCode = 'missing_photos' | 'missing_asset' | 'missing_clip' | 'too_long' | 'no_story';
export class TimelineError extends Error {
  constructor(readonly code: TimelineErrorCode, message: string, readonly seconds?: number) {
    super(message);
    this.name = 'TimelineError';
  }
}

const sec = (s: number) => Math.round(s * FPS);
const COVER = sec(3);
const LEAD = sec(0.4);
const TAIL = sec(0.7);
const PER_PHOTO = sec(3);
const BREATH_AFTER_MOMENT = sec(2.5);
const BREATH_BEFORE_CLOSE = sec(1);
const CLOSE_LEAD = sec(0.6);
const CLOSE_TAIL = sec(1.6);
const CLOSE_MIN = sec(4);
const DISSOLVE = 12;
const LONG_PHOTO = sec(7);
const SOLO = 0.6;
const DUCKED = SOLO * 10 ** (-15 / 20);

export const clipFrames = (c: Pick<Clip, 'durationSamples' | 'sampleRate'>) =>
  Math.ceil((c.durationSamples / c.sampleRate) * FPS);

/** Reading time for films without a voice, and a rough speech estimate before audio exists. */
export const textFrames = (text: string) => {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(sec(1.5), sec(words / 2.5));
};

/** Honors the creator's choices, then gives each remaining photo to the beat that needs it most. */
export function assignPhotos(photos: PhotoChoice[], beats: Beat[], weight: (b: Beat) => number): Map<Beat, PhotoChoice[]> {
  const count = new Map<Beat, number>(beats.map((b) => [b, 0]));
  const chosen = new Map<string, Beat>();
  const free: PhotoChoice[] = [];
  for (const p of photos) {
    if (p.beat && count.has(p.beat)) {
      chosen.set(p.assetId, p.beat);
      count.set(p.beat, count.get(p.beat)! + 1);
    } else free.push(p);
  }
  const quota = new Map<Beat, number>(beats.map((b) => [b, 0]));
  for (let i = 0; i < free.length; i++) {
    const filled = (b: Beat) => count.get(b)! + quota.get(b)!;
    const next = beats.find((b) => filled(b) === 0) ??
      [...beats].sort((a, b) => weight(b) / filled(b) - weight(a) / filled(a))[0]!;
    quota.set(next, quota.get(next)! + 1);
  }
  let i = 0;
  for (const b of beats) for (let n = quota.get(b)!; n > 0; n--) chosen.set(free[i++]!.assetId, b);
  return new Map(beats.map((b) => [b, photos.filter((p) => chosen.get(p.assetId) === b)]));
}

function splitShots(photos: PhotoChoice[], from: number, duration: number): { from: number; duration: number }[] {
  const n = photos.length;
  const favorites = photos.filter((p) => p.favorite).length;
  const roomy = favorites > 0 && favorites < n && (duration - favorites * FPS) / n >= PER_PHOTO;
  const base = roomy ? (duration - favorites * FPS) / n : duration / n;
  const edges = [0];
  let at = 0;
  for (const p of photos) edges.push((at += base + (roomy && p.favorite ? FPS : 0)));
  edges[n] = duration;
  return photos.map((_, i) => {
    const a = Math.round(edges[i]!);
    return { from: from + a, duration: Math.round(edges[i + 1]!) - a };
  });
}

function musicEnvelope(cues: { from: number; duration: number }[], total: number) {
  const fadeOut = total - sec(2.5);
  const spans: { a: number; b: number }[] = [];
  for (const c of cues) {
    const last = spans.at(-1);
    if (last && c.from - last.b < sec(2)) last.b = c.from + c.duration;
    else spans.push({ a: c.from, b: c.from + c.duration });
  }
  const level = (f: number) => {
    let v = SOLO;
    for (const s of spans) {
      const down = Math.min(1, Math.max(0, (f - (s.a - 14)) / 14));
      const up = Math.min(1, Math.max(0, (f - s.b) / 30));
      v = Math.min(v, SOLO + (DUCKED - SOLO) * Math.min(down, 1 - up));
    }
    const edge = Math.min(1, f / FPS, Math.max(0, (total - 1 - f) / (total - 1 - fadeOut)));
    return Number((v * edge).toFixed(4));
  };
  const points = new Set([0, FPS, fadeOut, total - 1]);
  for (const s of spans) for (const f of [s.a - 14, s.a, s.b, s.b + 30]) if (f > 0 && f < total - 1) points.add(f);
  return [...points].sort((a, b) => a - b).map((f) => ({ frame: f, volume: level(f) }));
}

type Plan = {
  id: string; kind: Scene['kind']; beat: Beat | null; photos: PhotoChoice[];
  lead: number; speech: number; duration: number; share: number;
};

/** Turns a frozen draft and measured audio into exact frame numbers. Pure and deterministic. */
export function compileTimeline(input: CompileInput): { manifest: Manifest; suggestions: string[] } {
  const { draft, photos: meta, clips } = input;
  if (draft.photos.length === 0) throw new TimelineError('missing_photos', 'The film has no photos.');
  for (const p of draft.photos)
    if (!meta[p.assetId]) throw new TimelineError('missing_asset', `Photo ${p.assetId} is not ready.`);

  const voiced = draft.settings.narration === 'voice';
  const paragraphs = BEATS.flatMap((b) => draft.script.filter((p) => p.beat === b && p.text.trim()));
  if (paragraphs.length === 0) throw new TimelineError('no_story', 'The film has no story yet.');
  const dedication = draft.dedication.trim();
  const speechFrames = (key: ClipKey, text: string) => {
    if (!text) return 0;
    if (!voiced) return textFrames(text);
    const clip = clips[key];
    if (!clip) throw new TimelineError('missing_clip', `Narration for ${key} is missing.`);
    return clipFrames(clip);
  };

  const cover = draft.photos.find((p) => p.assetId === draft.coverAssetId) ?? draft.photos.find((p) => p.assetId !== draft.endingAssetId) ?? draft.photos[0]!;
  const rest = draft.photos.filter((p) => p !== cover);
  const ending = rest.find((p) => p.assetId === draft.endingAssetId) ?? rest.at(-1) ?? cover;
  const body = rest.filter((p) => p !== ending);
  const beats = paragraphs.map((p) => p.beat);
  const spoken = new Map(paragraphs.map((p) => [p.beat, speechFrames(p.beat, p.text)]));
  const assigned = assignPhotos(body, beats, (b) => spoken.get(b)!);

  const plans: Plan[] = [
    { id: 'cover', kind: 'cover', beat: null, photos: [cover], lead: 0, speech: 0, duration: COVER, share: 1 },
    ...beats.map((b, i): Plan => {
      const photos = assigned.get(b)!;
      const breath = i === beats.length - 1 ? BREATH_BEFORE_CLOSE : b === 'moment' ? BREATH_AFTER_MOMENT : 0;
      const speech = spoken.get(b)!;
      return {
        id: b, kind: 'beat', beat: b, photos, lead: LEAD, speech, share: Math.max(1, photos.length) * 2,
        duration: Math.max(LEAD + speech + TAIL + breath, PER_PHOTO * photos.length),
      };
    }),
  ];
  const closeSpeech = speechFrames('closing', dedication);
  plans.push({
    id: 'closing', kind: 'closing', beat: null, photos: [ending], lead: CLOSE_LEAD, speech: closeSpeech, share: 1,
    duration: Math.max(CLOSE_MIN, CLOSE_LEAD + closeSpeech + CLOSE_TAIL),
  });

  let total = plans.reduce((a, p) => a + p.duration, 0);
  if (total > MAX_FRAMES) {
    const over = Math.ceil((total - MAX_FRAMES) / FPS);
    throw new TimelineError(
      'too_long',
      `This cut runs ${Math.ceil(total / FPS)} seconds. Shorten a paragraph or remove photos to save ${over} seconds.`,
      total / FPS,
    );
  }
  const slack = Math.max(MIN_FRAMES, input.minFrames ?? 0) - total;
  if (slack > 0) {
    const shares = plans.reduce((a, p) => a + p.share, 0);
    let given = 0;
    let acc = 0;
    for (const p of plans) {
      acc += p.share;
      const upTo = Math.round((acc / shares) * slack);
      const extra = upTo - given;
      given = upTo;
      p.duration += extra;
      if (p.kind !== 'cover') p.lead += Math.min(sec(1), Math.round(extra * 0.25));
    }
    total += slack;
  }

  const suggestions: string[] = [];
  const scenes: Scene[] = [];
  const cues: Manifest['narration'] = [];
  const captions: Caption[] = [];
  let at = 0;
  let shotIndex = 0;
  let previous: PhotoShot | null = null;

  for (const plan of plans) {
    // A beat with no picture of its own stays on the previous one instead of going blank.
    const carried: boolean = plan.photos.length === 0 && previous !== null;
    const list: PhotoChoice[] = carried ? [draft.photos.find((p) => p.assetId === previous!.assetId)!] : plan.photos;
    const shots: PhotoShot[] = splitShots(list, at, plan.duration).map((span, i): PhotoShot => {
      const choice = list[i]!;
      const m = meta[choice.assetId]!;
      const amount = choice.still ? 0 : Math.min(0.045, (span.duration / FPS) * 0.007);
      const inward = shotIndex++ % 2 === 0;
      const zoom = carried
        ? { from: previous!.zoom.to, to: previous!.zoom.to }
        : { from: inward ? 1 : 1 + amount, to: inward ? 1 + amount : 1 };
      return {
        id: `${plan.id}-${i + 1}`, assetId: choice.assetId, digest: m.digest, ...span, hold: 0,
        dissolve: i === 0 && plan.kind !== 'cover' && !carried ? DISSOLVE : 0,
        width: m.width, height: m.height, fit: choice.fit, focal: choice.focal, zoom,
      };
    });
    if (previous && shots[0]!.dissolve) previous.hold = DISSOLVE;
    if (plan.kind === 'beat' && shots.some((s) => s.duration > LONG_PHOTO))
      suggestions.push(`Some photos in “${plan.id}” stay on screen for more than 7 seconds. Move another photo there if you have one.`);
    previous = shots.at(-1)!;
    scenes.push({ id: plan.id, kind: plan.kind, beat: plan.beat, from: at, duration: plan.duration, photos: shots });

    const key: ClipKey | null = plan.kind === 'closing' ? 'closing' : plan.beat;
    if (key && plan.speech > 0) {
      const from = at + plan.lead;
      const clip = voiced ? clips[key] : undefined;
      if (clip)
        cues.push({
          id: key, assetId: clip.assetId, digest: clip.digest, from, duration: plan.speech,
          durationSamples: clip.durationSamples, sampleRate: clip.sampleRate,
        });
      const text = paragraphs.find((p) => p.beat === key)?.text;
      if (text)
        captions.push(...timeCaptions({ phrases: captionPhrases(text), from, duration: plan.speech, fps: FPS, pauses: clip?.pauses }));
    }
    at += plan.duration;
  }

  const closing = scenes.at(-1)!;
  const music = draft.settings.music;
  const manifest = ManifestSchema.parse({
    version: MANIFEST_VERSION, template: TEMPLATE, fps: FPS, width: WIDTH, height: HEIGHT,
    durationInFrames: total,
    title: `For ${draft.recipientName.trim()}`,
    dedication: { text: draft.dedication, from: closing.from + DISSOLVE, duration: closing.duration - DISSOLVE },
    scenes, narration: cues, captions,
    captionStyle: voiced ? (draft.settings.captions ? 'subtitle' : 'off') : 'card',
    music: music === 'none' ? null : { track: music, license: TRACKS[music].license, envelope: musicEnvelope(cues, total) },
    speech: voiced ? input.speech : null,
  } satisfies Manifest);
  return { manifest, suggestions };
}

/** Rough running time for the script screen, before any audio has been made. */
export function estimateSeconds(draft: Draft): number {
  const clip = (text: string): Clip => ({ assetId: 'estimate', digest: '', durationSamples: textFrames(text), sampleRate: FPS });
  const clips: CompileInput['clips'] = { closing: clip(draft.dedication) };
  for (const p of draft.script) clips[p.beat] = clip(p.text);
  try {
    const photos = Object.fromEntries(draft.photos.map((p) => [p.assetId, { digest: '', width: 1, height: 1 }]));
    return compileTimeline({ draft, photos, clips, speech: null }).manifest.durationInFrames / FPS;
  } catch (e) {
    if (e instanceof TimelineError) return e.seconds ?? 0;
    throw e;
  }
}

/** JSON with sorted keys, so equal manifests always have equal digests. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
