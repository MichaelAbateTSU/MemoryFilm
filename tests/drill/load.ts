/**
 * A bounded load test against the production build and its own database on this machine. The load generator
 * shares the same CPUs, so real capacity is higher than these numbers. `pnpm build && pnpm loadtest`
 * Stops raising the load once over 1% of requests fail or the slowest 5% take more than 2 seconds.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { handlePaymentWebhook } from '@memoryfilm/services';
import type { DemoPayments } from '@memoryfilm/services';
import { checkout, readyFilm, startContext } from '../integration/harness.ts';
import { requestCode, userFromToken, verifyCode } from '@memoryfilm/services';

const PORT = 3200;
const BASE = `http://localhost:${PORT}`;
const secret = 'load-test-secret-load-test-secret-1';
const { ctx, dataDir, stop } = await startContext({}, { APP_SECRET: secret, APP_URL: BASE });
const { demoCode } = await requestCode(ctx, 'load@example.com', 'x');
const { token } = await verifyCode(ctx, 'load@example.com', demoCode!, 'x');
const user = (await userFromToken(ctx, token))!;
const film = await readyFilm(ctx, user);
const c = await checkout(ctx, user, film);
const e = await (ctx.payments as DemoPayments).pay(c.session);
await handlePaymentWebhook(ctx, e.raw, e.signature);

const web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
  cwd: 'apps/web', stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', ALLOW_DEMO_PROVIDERS: '1', DATABASE_URL: ctx.config.DATABASE_URL, DATA_DIR: dataDir, APP_SECRET: secret, APP_URL: BASE },
});
const memory = () => Math.round(Number(/VmRSS:\s+(\d+)/.exec(execFileSync('cat', [`/proc/${web.pid}/status`]).toString())![1]) / 1024);
const scratch = await mkdtemp(path.join(tmpdir(), 'mf-load-'));
const cookie = `mf_session=${token}`;
/** Roughly what a visit costs: mostly the home page, then people with a film open, whose pages check for news. */
const MIX: [number, string, boolean][] = [[45, '/', false], [15, '/create', false], [15, `/api/projects/${film.id}/status`, true], [15, `/api/orders/${c.orderId}`, true], [5, `/films/${film.id}`, true], [5, `/orders/${c.orderId}`, true]];
const deck = MIX.flatMap(([n, url, signed]) => Array.from({ length: n }, () => [url, signed] as const));

async function stage(name: string, people: number, seconds: number) {
  const times: number[] = [];
  let bad = 0;
  const until = Date.now() + seconds * 1000;
  const start = Date.now();
  let connections = 0;
  const watch = setInterval(() => void ctx.sql<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where datname = current_database()`.then(([r]) => { connections = Math.max(connections, r!.n); }, () => undefined), 500);
  await Promise.all(Array.from({ length: people }, async () => {
    while (Date.now() < until) {
      const [url, signed] = deck[Math.floor(Math.random() * deck.length)]!;
      const t = performance.now();
      try {
        const res = await fetch(BASE + url, { headers: signed ? { cookie } : {}, signal: AbortSignal.timeout(10_000) });
        await res.arrayBuffer();
        if (!res.ok) bad++;
      } catch { bad++; }
      times.push(performance.now() - t);
    }
  }));
  clearInterval(watch);
  times.sort((a, b) => a - b);
  const at = (p: number) => Math.round(times[Math.floor(times.length * p)] ?? 0);
  const r = { stage: name, people, requests: times.length, perSecond: Math.round(times.length / ((Date.now() - start) / 1000)), p50: at(0.5), p95: at(0.95), p99: at(0.99), failed: bad, webMemoryMb: memory(), databaseConnections: connections };
  console.log(JSON.stringify(r));
  return r;
}

const results = [];
try {
  for (let i = 0; i < 60 && !(await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)); i++) await sleep(500);
  await stage('warm up', 4, 5);
  const before = memory();
  for (const people of [5, 20, 50, 100, 200]) {
    const r = await stage('steady', people, 12);
    results.push(r);
    if (r.failed / r.requests > 0.01 || r.p95 > 2000) break;
  }
  results.push(await stage('burst', 300, 5), await stage('recovery', 5, 8), await stage('sustained', 20, 60));
  await mkdir('docs/release/drill', { recursive: true });
  await writeFile('docs/release/drill/load.json', `${JSON.stringify({ ranAt: new Date().toISOString(), machine: `${cpus().length} CPUs, shared with the load generator and the database`, webMemoryBeforeMb: before, results }, null, 2)}\n`);
} finally {
  web.kill('SIGKILL');
  await stop();
  await rm(scratch, { recursive: true, force: true });
}
process.exit(0);
