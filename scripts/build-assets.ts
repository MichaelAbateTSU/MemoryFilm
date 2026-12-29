import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildMusic } from './assets/music.ts';
import { buildPictures } from './assets/pictures.ts';

const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const only = process.argv[2];

if (!only || only === 'fonts') {
  mkdirSync(at('apps/web/public/film/fonts'), { recursive: true });
  for (const subset of ['latin', 'latin-ext', 'vietnamese'])
    copyFileSync(
      at(`apps/web/node_modules/@fontsource-variable/newsreader/files/newsreader-${subset}-standard-normal.woff2`),
      at(`apps/web/public/film/fonts/newsreader-${subset}.woff2`),
    );
  copyFileSync(at('apps/web/node_modules/@fontsource-variable/newsreader/LICENSE'), at('apps/web/public/film/fonts/OFL.txt'));
}
if (!only || only === 'pictures') await buildPictures(at('tests/fixtures/rosa/photos'));
if (!only || only === 'music') buildMusic(at('apps/web/public/film/music'));
