import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const docker = (args: string[], show = false) => spawnSync('docker', args, { stdio: show ? 'inherit' : 'pipe', encoding: 'utf8' });

export async function startDatabase(): Promise<void> {
  if (docker(['info']).status !== 0)
    throw new Error('Docker is not running. Start it, or set DATABASE_URL in .env to a Postgres you already have.');
  if (docker(['compose', 'version']).status === 0) {
    if (docker(['compose', 'up', '-d', '--wait', 'db'], true).status !== 0) throw new Error('The database did not start.');
    return;
  }
  const name = 'memoryfilm-db';
  if (docker(['inspect', name]).status === 0) docker(['start', name]);
  else
    docker(['run', '-d', '--name', name, '-p', '127.0.0.1:54329:5432', '-v', 'memoryfilm-db:/var/lib/postgresql/data',
      '-e', 'POSTGRES_USER=memoryfilm', '-e', 'POSTGRES_PASSWORD=memoryfilm', '-e', 'POSTGRES_DB=memoryfilm', 'postgres:17-alpine'], true);
  // The image restarts once while it initializes, so ask over TCP, which only the final server answers.
  for (let i = 0; i < 60; i++) {
    if (docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'memoryfilm']).status === 0) return;
    await sleep(500);
  }
  throw new Error('The database did not start.');
}

if (import.meta.main ?? process.argv[1]?.endsWith('db-up.ts')) await startDatabase();
