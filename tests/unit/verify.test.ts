import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { compileTimeline } from '@memoryfilm/film';
import { verifyExport } from '../../apps/worker/src/media/verify.ts';
import { compileInput, filmDraft } from '../helpers.ts';

let dir: string;
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'mf-verify-')); });
afterAll(() => rm(dir, { recursive: true, force: true }));
const { manifest } = compileTimeline(compileInput(filmDraft(8)));
const seconds = manifest.durationInFrames / 30;

const film = (name: string, video: string, audio = 'sine=f=220', length = seconds) => {
  const file = path.join(dir, `${name}.mp4`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${video}:s=1920x1080:r=30:d=${length}`, '-f', 'lavfi', '-i', `${audio}:r=48000`,
    '-ac', '2', ...(name === 'gap' ? ['-vf', "drawbox=c=black:t=fill:enable='between(t,10,12)'"] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', String(length), file]);
  return file;
};

it('accepts a very dark film but not one with blank frames', async () => {
  // About as dark as the backdrop gets behind a night photo.
  expect((await verifyExport(film('night', 'color=c=0x0c0805'), manifest)).seconds).toBeCloseTo(seconds, 1);
  await expect(verifyExport(film('gap', 'color=c=0x886644'), manifest)).rejects.toMatchObject({ code: 'blank_frames' });
});
it('rejects a film that is silent or the wrong length', async () => {
  await expect(verifyExport(film('silent', 'color=c=0x886644', 'anullsrc=cl=mono'), manifest)).rejects.toMatchObject({ code: 'silent' });
  await expect(verifyExport(film('short', 'color=c=0x886644', 'sine=f=220', seconds - 1), manifest)).rejects.toMatchObject({ code: 'duration' });
});
