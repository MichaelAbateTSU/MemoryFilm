import { readdir, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createContext, honorDeletions, loadRootEnv, readConfig, runMaintenance } from '@memoryfilm/services';
import { SCRATCH_PREFIX } from './jobs/handlers.ts';
import { filmBundle, removeBundle } from './media/render.ts';
import { HEAVY, LIGHT, describe, lane, log, sweep } from './runner.ts';

loadRootEnv();
const config = readConfig();
const ctx = createContext(config);
const stop = new AbortController();
const beats = new Map<string, number>();

async function clearScratch() {
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(SCRATCH_PREFIX)) continue;
    const dir = path.join(tmpdir(), name);
    const info = await stat(dir).catch(() => null);
    if (info && Date.now() - info.mtimeMs > 6 * 3600_000) await rm(dir, { recursive: true, force: true });
  }
}

async function maintenance() {
  while (!stop.signal.aborted) {
    beats.set('maintenance', Date.now());
    try {
      await sweep(ctx);
      await runMaintenance(ctx);
      await clearScratch();
    } catch (e) {
      log('maintenance_error', { ...describe(e), ...(process.env.NODE_ENV === 'production' ? {} : { message: (e as Error).message }) });
    }
    await sleep(60_000, undefined, { signal: stop.signal }).catch(() => undefined);
  }
}

const health = createServer(async (_req, res) => {
  const database = await ctx.sql`select 1`.then(() => true, () => false);
  const alive = Date.now() - (beats.get('maintenance') ?? 0) < 5 * 60_000;
  res.writeHead(database && alive ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify({ database, alive }));
}).listen(Number(process.env.WORKER_PORT ?? 3001));

for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => stop.abort());

log('worker_started', { drivers: config.drivers });
await honorDeletions(ctx).then((n) => { if (n.films || n.accounts) log('deletions_repeated', n); }, (e: unknown) => log('deletions_check_failed', describe(e)));
filmBundle().catch((e: unknown) => log('bundle_failed', describe(e)));
await Promise.all([
  maintenance(),
  lane(ctx, LIGHT, stop.signal, () => beats.set('light-1', Date.now())),
  lane(ctx, LIGHT, stop.signal, () => beats.set('light-2', Date.now())),
  // Renders get their own lane, so free previews can never delay a paid film.
  lane(ctx, HEAVY, stop.signal, () => beats.set('render', Date.now())),
]);
health.close();
await ctx.sql.end({ timeout: 5 });
await removeBundle();
log('worker_stopped');
process.exit(0);
