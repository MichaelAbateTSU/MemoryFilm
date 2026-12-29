import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DraftSchema } from '@memoryfilm/contracts';
import type { Draft } from '@memoryfilm/contracts';
import { compileTimeline } from '@memoryfilm/film';
import type { ClipKey, CompileInput } from '@memoryfilm/film';
import { encodeWav, findPauses, parseWav, trimSilence } from '@memoryfilm/services';
import type { Speech } from '@memoryfilm/services';
import { normalizePhoto } from './media/photo.ts';

type FixtureFile = {
  targetSeconds: number;
  photos: { file: string; beat?: string; favorite?: boolean; cover?: boolean; ending?: boolean }[];
  draft: Record<string, unknown>;
};
export const ROSA = fileURLToPath(new URL('../../../tests/fixtures/rosa/', import.meta.url));

const stableId = (s: string) => {
  const h = createHash('sha256').update(s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** Builds a manifest and media folder from local files only. A paragraph can be replaced with <beat>.wav in voiceDir. */
export async function prepareFixture(dir: string, mediaDir: string, speech: Speech, voiceDir?: string) {
  const spec = JSON.parse(await readFile(path.join(dir, 'film.json'), 'utf8')) as FixtureFile;
  const id = (f: string) => stableId(`photo:${f}`);
  const draft: Draft = DraftSchema.parse({
    ...spec.draft,
    photos: spec.photos.map((p) => ({ assetId: id(p.file), beat: p.beat ?? null, favorite: p.favorite ?? false })),
    coverAssetId: id(spec.photos.find((p) => p.cover)?.file ?? spec.photos[0]!.file),
    endingAssetId: id(spec.photos.find((p) => p.ending)?.file ?? spec.photos.at(-1)!.file),
  });
  const photos: CompileInput['photos'] = {};
  for (const p of spec.photos) {
    const out = path.join(mediaDir, 'photos', id(p.file));
    await mkdir(out, { recursive: true });
    photos[id(p.file)] = await normalizePhoto(path.join(dir, 'photos', p.file), out);
  }
  await mkdir(path.join(mediaDir, 'narration'), { recursive: true });
  const clips: CompileInput['clips'] = {};
  const lines: [ClipKey, string][] = [...draft.script.map((p): [ClipKey, string] => [p.beat, p.text]), ['closing', draft.dedication]];
  for (const [key, text] of lines) {
    const own = voiceDir ? await readFile(path.join(voiceDir, `${key}.wav`)).catch(() => null) : null;
    const pcm = trimSilence(own ? parseWav(own) : await speech.synthesize(text, draft.settings.voice));
    const assetId = stableId(`voice:${key}`);
    const wav = encodeWav(pcm);
    await writeFile(path.join(mediaDir, 'narration', `${assetId}.wav`), wav);
    clips[key] = {
      assetId, digest: createHash('sha256').update(wav).digest('hex'),
      durationSamples: pcm.samples.length, sampleRate: pcm.sampleRate, pauses: findPauses(pcm),
    };
  }
  const { manifest, suggestions } = compileTimeline({
    draft, photos, clips, minFrames: spec.targetSeconds * 30,
    speech: { engine: speech.engine, voice: speech.voiceId(draft.settings.voice), demo: speech.demo },
  });
  return { manifest, suggestions, draft };
}
