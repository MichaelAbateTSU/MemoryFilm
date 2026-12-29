/**
 * A busy day, played through the real order code and a real database: 10,000 visitors, 300 purchases, 5% of films
 * needing a second try, 3% refunds, and a worker that stops partway. Rendering is replaced by a ready-made file,
 * because the question here is whether money and films still match afterwards. `pnpm scenario`
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { claim } from '@memoryfilm/db';
import { ProviderError, handlePaymentWebhook, intake, operatorAct, orderView, reconcile, runMaintenance, track } from '@memoryfilm/services';
import type { DemoPayments, User } from '@memoryfilm/services';
import { HEAVY, LIGHT, drain, runJob } from '../../apps/worker/src/runner.ts';
import { renderFilm } from '../../apps/worker/src/media/render.ts';
import { verifyExport } from '../../apps/worker/src/media/verify.ts';
import { checkout, fakeRender, readyFilm, signIn, startContext } from '../integration/harness.ts';

vi.mock('../../apps/worker/src/media/render.ts', () => ({ renderFilm: vi.fn() }));
vi.mock('../../apps/worker/src/media/verify.ts', async (original) => ({ ...(await original<object>()), verifyExport: vi.fn() }));

const VISITORS = 10_000, SALES = 300, RETRIES = 15, REFUNDS = 9;
let env: Awaited<ReturnType<typeof startContext>>;
beforeAll(async () => { env = await startContext({}, { OPERATOR_EMAILS: 'boss@example.com', MAX_WAIT_HOURS: '20' }); });
afterAll(() => env.stop());

/** How long buyers wait, from arrival times and the measured render time. One film at a time per worker. */
function waits(arrivals: number[], workers: number, renderMinutes: number, outage?: [number, number]) {
  const free = Array<number>(workers).fill(0);
  return arrivals.map((at) => {
    const w = free.indexOf(Math.min(...free));
    let start = Math.max(at, free[w]!);
    if (outage && start < outage[1] && start + renderMinutes > outage[0]) start = outage[1];
    free[w] = start + renderMinutes;
    return free[w]! - at;
  }).sort((a, b) => a - b);
}
const pick = (sorted: number[], p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!);

it('keeps every sale, film and refund matched through a busy, broken day', async () => {
  const { ctx } = env;
  const demo = ctx.payments as DemoPayments;
  vi.mocked(renderFilm).mockImplementation(fakeRender as never);
  vi.mocked(verifyExport).mockResolvedValue(undefined as never);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);

  const t0 = Date.now();
  await Promise.all(Array.from({ length: 8 }, async (_, k) => { for (let i = k; i < VISITORS; i += 8) await track(ctx, ctx.sql, 'landing_view'); }));
  const visitsMs = Date.now() - t0;

  const buyers: { user: User; orderId: string }[] = [];
  const events: { raw: string; signature: string }[] = [];
  for (let i = 0; i < SALES; i++) {
    await ctx.sql`delete from rate_limits`;
    const user = await signIn(ctx, `buyer${i}@example.com`);
    const film = await readyFilm(ctx, user);
    const c = await checkout(ctx, user, film);
    events.push(await demo.pay(c.session));
    buyers.push({ user, orderId: c.orderId });
  }
  // Notices arrive in a burst, each twice, in no particular order.
  const burst = Date.now();
  const mixed = [...events, ...events].map((e) => [Math.random(), e] as const).sort((a, b) => a[0] - b[0]);
  await Promise.all(Array.from({ length: 10 }, async (_, k) => { for (let i = k; i < mixed.length; i += 10) await handlePaymentWebhook(ctx, mixed[i]![1].raw, mixed[i]![1].signature); }));
  const webhooksMs = Date.now() - burst;
  expect(await ctx.sql`select 1 from jobs where type = 'render_export'`).toHaveLength(SALES);
  const busy = await intake(ctx);

  // Fifteen first tries fail.
  let failures = RETRIES;
  vi.mocked(renderFilm).mockImplementation((async (o: never) => {
    if (failures-- > 0) throw new ProviderError('storage_failed', true);
    return fakeRender(o);
  }) as never);
  // One worker takes a film and stops without a word. Two others carry on, and later pick it up.
  const lost = (await claim(ctx.sql, HEAVY))!;
  await ctx.sql`update jobs set lease_until = now() + interval '1 hour' where id = ${lost.id}`;
  const work = async () => { for (let job = await claim(ctx.sql, HEAVY); job; job = await claim(ctx.sql, HEAVY)) await runJob(ctx, job); };
  await Promise.all([work(), work()]);
  await ctx.sql`update jobs set run_after = now(), lease_until = now() - interval '1 second' where state in ('queued', 'running') and type = 'render_export'`;
  await Promise.all([work(), work()]);
  await drain(ctx, LIGHT);

  for (const b of buyers.slice(0, REFUNDS)) await operatorAct(ctx, b.user, b.orderId, { action: 'refund', seen: 0 });
  await runMaintenance(ctx);
  await drain(ctx, LIGHT);

  const [books] = await ctx.sql<{ orders: number; took: number; returned: number; delivered: number; films: number; retried: number; mails: number }[]>`
    select (select count(*)::int from orders where paid_at is not null) as orders, (select sum(amount_cents)::int from orders) as took, (select sum(refunded_cents)::int from orders) as returned,
      (select count(distinct order_id)::int from exports where state = 'ready') as delivered, (select count(*)::int from exports) as films,
      (select count(*)::int from jobs where type = 'render_export' and attempts > 1) as retried, (select count(*)::int from notifications where state = 'sent') as mails`;
  expect(books).toEqual({ orders: SALES, took: SALES * 1000, returned: REFUNDS * 1000, delivered: SALES, films: SALES, retried: RETRIES + 1, mails: SALES * 2 + REFUNDS });
  expect(await reconcile(ctx, { files: true })).toEqual([]);
  expect((await orderView(ctx, buyers.at(-1)!.user, buyers.at(-1)!.orderId)).state).toBe('ready');

  /* How long people would wait, at the speed measured here. */
  const RENDER = 3.5;
  const steady = Array.from({ length: SALES }, (_, i) => (i * 14 * 60) / SALES);
  // Half the day's sales inside two evening hours, as after an ad starts.
  const evening = [...Array.from({ length: 150 }, (_, i) => (i * 720) / 150), ...Array.from({ length: 150 }, (_, i) => 720 + (i * 120) / 150)];
  const rows = [1, 2, 4].flatMap((workers) => [['spread over 14 hours', steady], ['half of them in 2 hours', evening]].map(([shape, at]) => {
    const w = waits(at as number[], workers, RENDER * 1.05);
    const o = waits(at as number[], workers, RENDER * 1.05, [780, 960]);
    return { workers, shape: shape as string, p50: pick(w, 0.5), p95: pick(w, 0.95), max: pick(w, 1), maxWithOutage: pick(o, 1), late: o.filter((x) => x > 24 * 60).length };
  }));
  const result = {
    ranAt: new Date().toISOString(), visitors: VISITORS, sales: SALES, ...books, refunds: REFUNDS, tookUsd: books!.took / 100, returnedUsd: books!.returned / 100, findings: 0,
    waitQuotedAtPeakMinutes: Math.round(busy.waitMinutes), visitEventsPerSecond: Math.round(VISITORS / (visitsMs / 1000)), paymentNoticesPerSecond: Math.round((SALES * 2) / (webhooksMs / 1000)), waitsInMinutes: rows,
  };
  await mkdir('docs/release/drill', { recursive: true });
  await writeFile('docs/release/drill/busy-day.json', `${JSON.stringify(result, null, 2)}\n`);
  vi.mocked(console.log).mockRestore();
  console.log(JSON.stringify(result, null, 1));
}, 30 * 60_000);
