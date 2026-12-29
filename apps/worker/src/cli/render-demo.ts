import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createSpeech, loadRootEnv, readConfig } from '@memoryfilm/services';
import { ROSA, prepareFixture } from '../fixture.ts';
import { removeBundle, renderFilm } from '../media/render.ts';
import { verifyExport } from '../media/verify.ts';

loadRootEnv();
const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: { fixture: { type: 'string', default: ROSA }, voice: { type: 'string' }, out: { type: 'string', default: 'out/rosa.mp4' } },
});
const config = readConfig();
const speech = createSpeech(config);
const output = path.resolve(config.root, values.out);
const scratch = await mkdtemp(path.join(tmpdir(), 'memoryfilm-demo-'));
try {
  if (speech.demo && !values.voice)
    console.log('DEMO MODE: no voice is installed, so the narration is silent. Run "pnpm voices:install" or pass --voice <folder of WAVs>.');
  const { manifest, suggestions } = await prepareFixture(path.resolve(values.fixture), path.join(scratch, 'media'), speech, values.voice);
  suggestions.forEach((s) => console.log(`Suggestion: ${s}`));
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output.replace(/\.mp4$/, '.manifest.json'), JSON.stringify(manifest, null, 2));
  let shown = 0;
  const started = Date.now();
  await renderFilm({
    manifest, mediaDir: path.join(scratch, 'media'), output, scratch, browser: config.REMOTION_BROWSER_EXECUTABLE,
    onProgress: (p) => { if (p - shown >= 0.1) console.log(`Rendering ${Math.round((shown = p) * 100)}%`); },
  });
  const result = await verifyExport(output, manifest);
  console.log(JSON.stringify({ file: output, renderSeconds: Math.round((Date.now() - started) / 1000), ...result }, null, 2));
} finally {
  await rm(scratch, { recursive: true, force: true });
  await removeBundle();
}
