import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startDatabase } from './db-up.ts';
import { chromeForRendering } from './find-chrome.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);

for (const tool of ['ffmpeg', 'ffprobe'])
  if (spawnSync(tool, ['-version']).status !== 0) {
    console.error(`${tool} is missing. Install it with "brew install ffmpeg" or "sudo apt install ffmpeg", then run this again.`);
    process.exit(1);
  }
if (!existsSync('.env')) {
  const chrome = chromeForRendering();
  let env = readFileSync('.env.example', 'utf8').replace(/^APP_SECRET=.*$/m, `APP_SECRET=${randomBytes(32).toString('hex')}`);
  if (chrome) env = env.replace(/^REMOTION_BROWSER_EXECUTABLE=.*$/m, `REMOTION_BROWSER_EXECUTABLE=${chrome}`);
  writeFileSync('.env', env);
  console.log('Created .env');
}
await startDatabase();
execFileSync('pnpm', ['-s', 'db:migrate'], { stdio: 'inherit' });
console.log('\nReady. Run "pnpm voices:install" once for real narration, then "pnpm dev".');
