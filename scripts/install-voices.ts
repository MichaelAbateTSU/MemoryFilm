import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { kokoroDir, loadRootEnv, readConfig } from '@memoryfilm/services';

const URL_ = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-en-v0_19.tar.bz2';
const SHA256 = 'c9f0dd393615805b0bab050c340834d5e684e732aec91c0e860cd30e982c08bd';

loadRootEnv();
const target = kokoroDir(readConfig().dataDir);
if (existsSync(target)) {
  console.log('The voices are already installed.');
} else {
  console.log('Downloading the Kokoro voices (about 100 MB)…');
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`Download failed with status ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== SHA256) throw new Error('The download does not match its expected checksum. Nothing was installed.');
  const dir = path.dirname(target);
  mkdirSync(dir, { recursive: true });
  const archive = path.join(dir, 'kokoro.tar.bz2');
  writeFileSync(archive, data);
  execFileSync('tar', ['xjf', archive, '-C', dir]);
  rmSync(archive);
  console.log('Installed. Restart "pnpm dev" to use them.');
}
