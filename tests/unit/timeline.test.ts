import { describe, expect, it } from 'vitest';
import { ManifestSchema } from '@memoryfilm/contracts';
import { TimelineError, captionPhrases, clipFrames, compileTimeline, estimateSeconds, timeCaptions } from '@memoryfilm/film';
import { compileInput, filmDraft } from '../helpers.ts';

const shots = (m: ReturnType<typeof compileTimeline>['manifest']) => m.scenes.flatMap((s) => s.photos);

describe('timeline', () => {
  it('fills a requested 60 seconds with exactly 1,800 frames and no gaps', () => {
    const { manifest } = compileTimeline({ ...compileInput(filmDraft()), minFrames: 1800 });
    expect(manifest.durationInFrames).toBe(1800);
    let at = 0;
    for (const s of shots(manifest)) {
      expect(s.from).toBe(at);
      at += s.duration;
    }
    expect(at).toBe(1800);
  });

  it.each([8, 13, 24])('shows every one of %i photos, for short and long speech', (count) => {
    for (const long of [2, 20]) {
      const draft = filmDraft(count);
      const { manifest } = compileTimeline(compileInput(draft, { opening: long, moment: long, reflection: long }));
      expect(new Set(shots(manifest).map((s) => s.assetId))).toEqual(new Set(draft.photos.map((p) => p.assetId)));
      expect(manifest.durationInFrames).toBeGreaterThanOrEqual(45 * 30);
      expect(manifest.durationInFrames).toBeLessThanOrEqual(120 * 30);
    }
  });

  it('never clips a word and ends the voice before the final fade', () => {
    const input = compileInput(filmDraft(), { opening: 6.013, moment: 14.027, reflection: 9.001, closing: 3.333 });
    const { manifest } = compileTimeline(input);
    for (const cue of manifest.narration) expect(cue.duration).toBe(clipFrames({ durationSamples: cue.durationSamples, sampleRate: cue.sampleRate }));
    const last = manifest.narration.at(-1)!;
    expect(last.id).toBe('closing');
    expect(last.from + last.duration).toBeLessThanOrEqual(manifest.durationInFrames - 26);
  });

  it('keeps chosen photos in their paragraph, in the creator’s order, with cover and ending in place', () => {
    const draft = filmDraft(10);
    draft.photos[7]!.beat = 'opening';
    draft.photos[2]!.beat = 'reflection';
    draft.coverAssetId = draft.photos[5]!.assetId;
    draft.endingAssetId = draft.photos[0]!.assetId;
    const { manifest } = compileTimeline(compileInput(draft));
    const scene = (id: string) => manifest.scenes.find((s) => s.id === id)!.photos.map((p) => p.assetId);
    expect(scene('cover')).toEqual([draft.photos[5]!.assetId]);
    expect(scene('closing')).toEqual([draft.photos[0]!.assetId]);
    expect(scene('opening')).toContain(draft.photos[7]!.assetId);
    expect(scene('reflection')).toContain(draft.photos[2]!.assetId);
    for (const id of ['opening', 'moment', 'reflection']) {
      const order = scene(id).map((a) => draft.photos.findIndex((p) => p.assetId === a));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it('ends on the first photo when it was chosen, using the next one as the cover', () => {
    const draft = filmDraft(8);
    draft.endingAssetId = draft.photos[0]!.assetId;
    const { scenes } = compileTimeline(compileInput(draft)).manifest;
    expect(scenes[0]!.photos[0]!.assetId).toBe(draft.photos[1]!.assetId);
    expect(scenes.at(-1)!.photos[0]!.assetId).toBe(draft.photos[0]!.assetId);
  });

  it('holds the previous picture when every photo was given to one paragraph', () => {
    const draft = filmDraft(8);
    draft.photos.forEach((p) => (p.beat = 'opening'));
    const { manifest } = compileTimeline(compileInput(draft));
    expect(shots(manifest).every((s) => s.duration > 0)).toBe(true);
    expect(manifest.scenes.find((s) => s.id === 'moment')!.photos).toHaveLength(1);
  });

  it('refuses a cut over two minutes and says how much to save', () => {
    const run = () => compileTimeline(compileInput(filmDraft(24), { opening: 40, moment: 40, reflection: 40 }));
    expect(run).toThrow(TimelineError);
    expect(run).toThrow(/Shorten a paragraph or remove photos to save \d+ seconds/);
  });

  it('fails on a photo or recording that does not exist', () => {
    const input = compileInput(filmDraft());
    expect(() => compileTimeline({ ...input, photos: {} })).toThrow(/not ready/);
    expect(() => compileTimeline({ ...input, clips: { ...input.clips, moment: undefined } })).toThrow(/Narration for moment/);
  });

  it('leaves a photo motionless when asked and keeps every zoom inside the safe range', () => {
    const draft = filmDraft();
    draft.photos[3]!.still = true;
    for (const s of shots(compileTimeline(compileInput(draft)).manifest)) {
      if (s.assetId === draft.photos[3]!.assetId) expect(s.zoom).toEqual({ from: 1, to: 1 });
      expect(Math.max(s.zoom.from, s.zoom.to)).toBeLessThanOrEqual(1.05);
    }
  });

  it('lowers music under speech and brings it back in the pauses', () => {
    const { manifest } = compileTimeline(compileInput(filmDraft()));
    const at = (f: number) => {
      const e = manifest.music!.envelope;
      const i = e.findIndex((p) => p.frame >= f);
      if (i <= 0) return e[0]!.volume;
      const [a, b] = [e[i - 1]!, e[i]!];
      return a.volume + ((b.volume - a.volume) * (f - a.frame)) / (b.frame - a.frame);
    };
    const moment = manifest.narration.find((n) => n.id === 'moment')!;
    const reflection = manifest.narration.find((n) => n.id === 'reflection')!;
    const db = 20 * Math.log10(at(moment.from + 20) / at(60));
    expect(db).toBeCloseTo(-15, 0);
    expect(at((moment.from + moment.duration + reflection.from) / 2)).toBeCloseTo(at(60), 1);
    expect(manifest.music!.envelope.at(-1)!.volume).toBe(0);
  });

  it('works without a voice or music by timing words for reading', () => {
    const { manifest } = compileTimeline({ ...compileInput(filmDraft(12, { settings: { narration: 'cards', music: 'none' } })), clips: {} });
    expect(manifest.narration).toEqual([]);
    expect(manifest.captionStyle).toBe('card');
    expect(manifest.captions.length).toBeGreaterThan(3);
    expect(manifest.music).toBeNull();
  });

  it('is deterministic, and changing music does not touch the recordings', () => {
    const input = compileInput(filmDraft());
    expect(compileTimeline(input).manifest).toEqual(compileTimeline(input).manifest);
    const other = compileTimeline({ ...input, draft: { ...input.draft, settings: { ...input.draft.settings, music: 'sunday-table' } } }).manifest;
    expect(other.narration).toEqual(compileTimeline(input).manifest.narration);
  });

  it('rejects manifests with overlaps, gaps or clipped audio', () => {
    const { manifest } = compileTimeline(compileInput(filmDraft()));
    const broken = (change: (m: typeof manifest) => void) => {
      const m = structuredClone(manifest);
      change(m);
      return ManifestSchema.safeParse(m).success;
    };
    expect(broken(() => undefined)).toBe(true);
    expect(broken((m) => (m.scenes[1]!.photos[0]!.from -= 1))).toBe(false);
    expect(broken((m) => (m.narration[1]!.from = 0))).toBe(false);
    expect(broken((m) => (m.narration[0]!.duration -= 1))).toBe(false);
    expect(broken((m) => (m.durationInFrames += 1))).toBe(false);
  });

  it('estimates length before any audio exists', () => {
    expect(estimateSeconds(filmDraft())).toBeGreaterThanOrEqual(45);
    const wordy = filmDraft();
    wordy.script.forEach((p) => (p.text = 'word '.repeat(130)));
    expect(estimateSeconds(wordy)).toBeGreaterThan(120);
  });
});

describe('captions', () => {
  it('keeps every word and at most two lines', () => {
    const text = 'I set the table in my own place, count the people coming over, and put out one more plate because that is what you would have done. Then I call you.';
    const phrases = captionPhrases(text);
    expect(phrases.join(' ')).toBe(text);
    expect(phrases.every((p) => p.length <= 84)).toBe(true);
  });
  it('does not split emoji or accented letters, even with no spaces', () => {
    const text = '👩‍👩‍👧‍👦'.repeat(100) + 'é'.repeat(50);
    expect(captionPhrases(text).join('')).toBe(text);
  });
  it('snaps to a real pause near the estimate', () => {
    const [a, b] = timeCaptions({ phrases: ['One short line.', 'Another short one.'], from: 100, duration: 120, fps: 30, pauses: [{ at: 1.5, length: 0.4 }] });
    expect(b!.from).toBe(100 + 51);
    expect(a!.duration + b!.duration).toBe(120);
  });
});
