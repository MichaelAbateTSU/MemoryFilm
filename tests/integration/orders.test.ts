import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { claim } from '@memoryfilm/db';
import {
  ProviderError, deleteProject, downloadUrl, handlePaymentWebhook, operatorAct, projectView, requestPreview, runMaintenance, saveDraft, startCheckout, submitCorrection, orderView,
} from '@memoryfilm/services';
import type { Ctx, LocalStorage, User } from '@memoryfilm/services';
import { HEAVY, LIGHT, drain, runJob, sweep } from '../../apps/worker/src/runner.ts';
import { renderFilm } from '../../apps/worker/src/media/render.ts';
import { checkout, fakeRender, readyFilm, signIn, startContext, stateOf } from './harness.ts';

vi.mock('../../apps/worker/src/media/render.ts', () => ({ renderFilm: vi.fn() }));
const render = vi.mocked(renderFilm);

let env: Awaited<ReturnType<typeof startContext>>;
let ctx: Ctx;
let user: User;
let n = 0;
beforeAll(async () => { env = await startContext(); ctx = env.ctx; });
afterAll(() => env.stop());
beforeEach(async () => {
  // Some tests end with a paid film still queued. Do not let the next test render it.
  await ctx.sql`update jobs set state = 'cancelled' where state = 'queued'`;
  render.mockReset().mockImplementation(fakeRender as never);
  user = await signIn(ctx, `buyer${n++}@example.com`);
});

const buy = async () => {
  const film = await readyFilm(ctx, user);
  const c = await checkout(ctx, user, film);
  const event = await c.demo.pay(c.session);
  await handlePaymentWebhook(ctx, event.raw, event.signature);
  return { film, ...c, event };
};
const count = async (table: string, where = 'true') => (await ctx.sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${table} where ${where}`))[0]!.n;
/** Edits the film and builds a new preview, as a buyer making a correction would. */
const change = async (id: string, dedication: string, photos?: (ids: string[]) => string[]) => {
  const v = await projectView(ctx, user, id);
  const draft = { ...v.draft, dedication };
  if (photos) draft.photos = photos(draft.photos.map((p) => p.assetId)).map((assetId) => v.draft.photos.find((p) => p.assetId === assetId)!);
  const { version } = await saveDraft(ctx, user, id, v.version, draft);
  await requestPreview(ctx, user, id, version);
  await drain(ctx, LIGHT);
  return (await projectView(ctx, user, id)).revision!;
};

describe('buying a film', () => {
  it('delivers the file, the email and the correction window', async () => {
    const { orderId, film } = await buy();
    expect(await stateOf(ctx, user, orderId)).toBe('queued');
    await drain(ctx);
    const order = await orderView(ctx, user, orderId);
    expect(order).toMatchObject({ state: 'ready', downloadable: true, correction: 'available', edition: 1 });
    expect(new Date(order.correctionDeadline!).getTime() - Date.now()).toBeGreaterThan(23.9 * 3600_000);
    expect(new Date(order.deletesAt!).getTime() - Date.now()).toBeGreaterThan(29.9 * 86400_000);
    expect(await downloadUrl(ctx, user, orderId)).toMatch(/^\/api\/storage\//);
    const mail = (await env.mail()).filter((m) => m.to === user.email && m.subject === 'Your film is ready');
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject + mail[0]!.text).not.toMatch(/Mom|Dani/);
    expect(render.mock.calls[0]![0].manifest).toBeDefined();
    expect((await projectView(ctx, user, film.id)).correction?.orderId).toBe(orderId);
  });

  it('makes one film however many times the callback arrives, even at once', async () => {
    const { orderId, event, demo, session } = await buy();
    const paid = await demo.retrieve(session);
    const again = demo.sign('checkout.session.async_payment_succeeded', {
      id: session, status: 'complete', payment_status: 'paid', payment_intent: paid.paymentId, amount_total: 1000, currency: 'usd', client_reference_id: orderId,
    });
    await Promise.all([event, event, again, again].map((e) => handlePaymentWebhook(ctx, e.raw, e.signature)));
    expect(await count('exports', `order_id = '${orderId}'`)).toBe(1);
    expect(await drain(ctx, HEAVY)).toBe(1);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('ignores forged events and events for the wrong amount', async () => {
    const film = await readyFilm(ctx, user);
    const { orderId, session, demo } = await checkout(ctx, user, film);
    const body = (amount: number) => ({ id: session, status: 'complete', payment_status: 'paid', payment_intent: `pi_${orderId}`, amount_total: amount, currency: 'usd', client_reference_id: orderId });
    const real = demo.sign('checkout.session.completed', body(1000));
    await expect(handlePaymentWebhook(ctx, real.raw.replace('1000', '1'), real.signature)).rejects.toMatchObject({ status: 400 });
    await expect(handlePaymentWebhook(ctx, real.raw, 't=1,v1=abc')).rejects.toMatchObject({ status: 400 });
    const cheap = demo.sign('checkout.session.completed', body(1));
    await handlePaymentWebhook(ctx, cheap.raw, cheap.signature);
    expect(await count('exports', `order_id = '${orderId}'`)).toBe(0);
    expect(await count('alerts', `order_id = '${orderId}' and kind = 'payment_mismatch'`)).toBe(1);
  });

  it('reuses an open checkout, and sends a paid buyer to the order instead of charging again', async () => {
    const film = await readyFilm(ctx, user);
    const input = { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! };
    const urls = await Promise.all([1, 2, 3].map(() => startCheckout(ctx, user, film.id, input)));
    expect(new Set(urls.map((u) => u.url)).size).toBe(1);
    const { demo, session, orderId } = await checkout(ctx, user, film);
    const event = await demo.pay(session);
    await handlePaymentWebhook(ctx, event.raw, event.signature);
    expect((await startCheckout(ctx, user, film.id, input)).url).toContain(`/orders/${orderId}`);
    expect(await count('orders', `project_id = '${film.id}'`)).toBe(1);
  });

  it('finds a payment whose callback never came', async () => {
    const film = await readyFilm(ctx, user);
    const { demo, session, orderId } = await checkout(ctx, user, film);
    await demo.pay(session);
    await ctx.sql`update orders set created_at = now() - interval '6 minutes' where id = ${orderId}`;
    await runMaintenance(ctx);
    expect(await count('exports', `order_id = '${orderId}'`)).toBe(1);
  });

  it('delivers the exact version that was bought, even if the film is edited before paying', async () => {
    const film = await readyFilm(ctx, user);
    const { demo, session, orderId } = await checkout(ctx, user, film);
    await change(film.id, 'A different ending.');
    const event = await demo.pay(session);
    await handlePaymentWebhook(ctx, event.raw, event.signature);
    await drain(ctx);
    expect(render.mock.calls[0]![0].manifest.dedication.text).toBe('Happy birthday, Mom. Love, Dani.');
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
    await expect(startCheckout(ctx, user, film.id, { revisionId: film.view.revision!.id, manifestDigest: 'f'.repeat(64) })).rejects.toMatchObject({ code: 'preview_stale' });
  });

  it('never opens a second payment for a film that was edited in another tab', async () => {
    const film = await readyFilm(ctx, user);
    const first = await checkout(ctx, user, film);
    const rev = await change(film.id, 'Edited elsewhere.');
    const second = await checkout(ctx, user, { ...film, view: { ...film.view, revision: rev } });
    expect((await first.demo.retrieve(first.session)).status).toBe('expired');
    const event = await second.demo.pay(second.session);
    await handlePaymentWebhook(ctx, event.raw, event.signature);
    const again = await startCheckout(ctx, user, film.id, { revisionId: rev.id, manifestDigest: rev.manifestDigest! });
    expect(again.url).toContain(`/orders/${second.orderId}`);
  });

  it('sends an old tab that already paid to its order, not to a new checkout', async () => {
    const film = await readyFilm(ctx, user);
    const { demo, session, orderId } = await checkout(ctx, user, film);
    const rev = await change(film.id, 'Edited elsewhere.');
    await demo.pay(session);
    const { url } = await startCheckout(ctx, user, film.id, { revisionId: rev.id, manifestDigest: rev.manifestDigest! });
    expect(url).toContain(`/orders/${orderId}`);
    expect(await count('orders', `project_id = '${film.id}'`)).toBe(1);
  });

  it('repeats a lost checkout request with identical details, and renews it when too little time is left', async () => {
    const film = await readyFilm(ctx, user);
    const input = { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! };
    const create = vi.spyOn(ctx.payments, 'createCheckout').mockRejectedValue(new ProviderError('stripe_unreachable', true));
    await expect(startCheckout(ctx, user, film.id, input)).rejects.toMatchObject({ code: 'checkout_unavailable' });
    await expect(startCheckout(ctx, user, film.id, input)).rejects.toMatchObject({ code: 'checkout_unavailable' });
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
    await ctx.sql`update orders set checkout_expires_at = now() + interval '20 minutes' where project_id = ${film.id}`;
    create.mockRestore();
    const spy = vi.spyOn(ctx.payments, 'createCheckout');
    await startCheckout(ctx, user, film.id, input);
    expect(spy.mock.calls[0]![0].attempt).toBe(2);
    expect(spy.mock.calls[0]![0].expiresAt.getTime() - Date.now()).toBeGreaterThan(31 * 60_000);
    spy.mockRestore();
  });

  it('cannot alter a frozen version, even with direct SQL', async () => {
    const film = await readyFilm(ctx, user);
    await expect(ctx.sql`update revisions set manifest = '{}' where project_id = ${film.id}`).rejects.toThrow(/frozen/);
    await expect(ctx.sql`update revisions set content = '{}' where project_id = ${film.id}`).rejects.toThrow(/frozen/);
  });
});

describe('when things break', () => {
  it('retries a failed render, then tells the buyer and the operator, and never asks for more money', async () => {
    const { orderId, film } = await buy();
    render.mockRejectedValue(new Error('chrome crashed'));
    for (let i = 0; i < 3; i++) {
      await drain(ctx, HEAVY);
      await ctx.sql`update jobs set run_after = now() where type = 'render_export' and state = 'queued'`;
    }
    expect(render).toHaveBeenCalledTimes(3);
    expect(await stateOf(ctx, user, orderId)).toBe('failed');
    expect(await count('alerts', `order_id = '${orderId}' and kind = 'render_failed'`)).toBe(1);
    await drain(ctx, LIGHT);
    expect((await env.mail()).filter((m) => m.to === user.email).map((m) => m.subject)).toContain('Your film is delayed');
    expect((await startCheckout(ctx, user, film.id, { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! })).url).toContain('/orders/');

    render.mockImplementation(fakeRender as never);
    await operatorAct(ctx, user, orderId, { action: 'retry' });
    await drain(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
    expect(await count('alerts', `order_id = '${orderId}' and resolved_at is null`)).toBe(0);
  });

  it('recovers when a worker dies midway, and the dead worker cannot publish later', async () => {
    const { orderId, film } = await buy();
    let release = () => {};
    const stuck = new Promise<void>((ok) => (release = ok));
    render.mockImplementationOnce(async (o) => { await stuck; await fakeRender(o); });
    const job = (await claim(ctx.sql, HEAVY))!;
    const dying = runJob(ctx, job);
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    await ctx.sql`update jobs set lease_until = now() - interval '1 second' where id = ${job.id}`;
    expect(await drain(ctx, HEAVY)).toBe(1);
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
    const winner = await ctx.sql`select asset_id from exports where order_id = ${orderId}`;
    release();
    await dying;
    expect(await ctx.sql`select asset_id from exports where order_id = ${orderId}`).toEqual(winner);
    expect(await count('assets', `project_id = '${film.id}' and kind = 'export'`)).toBe(1);
    expect(await count('notifications', `order_id = '${orderId}' and kind = 'delivered'`)).toBe(1);
  });

  it('reuses a finished upload when the worker died before saying so', async () => {
    const { orderId } = await buy();
    const put = ctx.storage.put.bind(ctx.storage);
    const spy = vi.spyOn(ctx.storage, 'put').mockImplementationOnce(async (...a) => { await put(...a); throw new Error('killed'); });
    await drain(ctx, HEAVY);
    spy.mockRestore();
    await ctx.sql`update jobs set run_after = now() where type = 'render_export' and state = 'queued'`;
    await drain(ctx, HEAVY);
    expect(render).toHaveBeenCalledTimes(1);
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
  });

  it('fails the order if the last attempt vanished without a word', async () => {
    const { orderId } = await buy();
    await ctx.sql`update jobs set state = 'running', attempts = 3, lease_until = now() - interval '1 minute' where type = 'render_export' and state = 'queued'`;
    expect(await drain(ctx, HEAVY)).toBe(0);
    await sweep(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('failed');
  });

  it('does not deliver a broken file', async () => {
    const { orderId } = await buy();
    render.mockImplementation(async ({ output }) => { const { writeFile } = await import('node:fs/promises'); await writeFile(output, 'not a film'); });
    await drain(ctx, HEAVY);
    expect(await stateOf(ctx, user, orderId)).not.toBe('ready');
    await expect(downloadUrl(ctx, user, orderId)).rejects.toMatchObject({ code: 'not_ready' });
  });

  it('retries a failed email without rendering again', async () => {
    const { orderId } = await buy();
    const spy = vi.spyOn(ctx.mailer, 'send').mockRejectedValueOnce(new ProviderError('email_unreachable', true));
    await drain(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
    spy.mockRestore();
    await ctx.sql`update jobs set run_after = now() where type = 'send_email' and state = 'queued'`;
    await drain(ctx);
    expect((await env.mail()).filter((m) => m.to === user.email && m.subject === 'Your film is ready')).toHaveLength(1);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('raises one alert when a paid order stalls', async () => {
    const { orderId } = await buy();
    await ctx.sql`update jobs set created_at = now() - interval '11 minutes' where type = 'render_export' and state = 'queued'`;
    await runMaintenance(ctx);
    await runMaintenance(ctx);
    expect(await count('alerts', `order_id = '${orderId}' and kind = 'order_stalled'`)).toBe(1);
  });
});

describe('corrections', () => {
  it('replaces the film once, keeping the first until the new one is ready', async () => {
    const { orderId, film } = await buy();
    await drain(ctx);
    const first = await ctx.sql`select asset_id from exports where order_id = ${orderId} and edition = 1`;
    await expect(submitCorrection(ctx, user, orderId, film.view.revision!.id)).rejects.toMatchObject({ code: 'no_changes' });
    const rev = await change(film.id, 'Happy birthday, Mama. Love, Dani.', (ids) => [...ids].reverse());
    await submitCorrection(ctx, user, orderId, rev.id);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'queued', downloadable: true, correction: 'in_progress' });
    await expect(submitCorrection(ctx, user, orderId, rev.id)).rejects.toMatchObject({ code: 'correction_running' });
    await drain(ctx);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'ready', edition: 2, correction: 'used' });
    expect(render.mock.lastCall![0].manifest.dedication.text).toContain('Mama');
    expect(await ctx.sql`select asset_id from exports where order_id = ${orderId} and edition = 1`).toEqual(first);
    await expect(change(film.id, 'Once more.')).rejects.toMatchObject({ code: 'film_finished' });
    await expect(submitCorrection(ctx, user, orderId, rev.id)).rejects.toMatchObject({ code: 'correction_used' });
    await operatorAct(ctx, user, orderId, { action: 'grant_correction' });
    const next = await change(film.id, 'Once more.');
    await submitCorrection(ctx, user, orderId, next.id);
    await drain(ctx);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'ready', edition: 3, correction: 'used' });
  });

  it('is not used up by a failure, and the first film stays available', async () => {
    const { orderId, film } = await buy();
    await drain(ctx);
    const rev = await change(film.id, 'Version two.');
    await submitCorrection(ctx, user, orderId, rev.id);
    await ctx.sql`update jobs set attempts = 2 where type = 'render_export' and state = 'queued'`;
    render.mockRejectedValueOnce(new Error('no'));
    await drain(ctx);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'failed', downloadable: true, correction: 'available' });
    await submitCorrection(ctx, user, orderId, rev.id);
    await drain(ctx);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'ready', edition: 2 });
  });

  it('closes after 24 hours', async () => {
    const { orderId, film } = await buy();
    await drain(ctx);
    const rev = await change(film.id, 'Too late.');
    await ctx.sql`update orders set correction_deadline = now() - interval '1 second' where id = ${orderId}`;
    await expect(submitCorrection(ctx, user, orderId, rev.id)).rejects.toMatchObject({ code: 'correction_closed' });
    expect((await projectView(ctx, user, film.id)).correction).toBeNull();
  });
});

describe('deleting and refunding', () => {
  it('protects a paid film that is still being made, then removes everything after delivery', async () => {
    const { orderId, film } = await buy();
    await expect(deleteProject(ctx, user, film.id)).rejects.toMatchObject({ code: 'order_in_progress' });
    await drain(ctx);
    const url = await downloadUrl(ctx, user, orderId);
    await deleteProject(ctx, user, film.id);
    await expect(projectView(ctx, user, film.id)).rejects.toMatchObject({ status: 404 });
    await expect(downloadUrl(ctx, user, orderId)).rejects.toMatchObject({ code: 'film_deleted' });
    await drain(ctx);
    expect(await ctx.storage.list(`projects/${film.id}/`)).toEqual([]);
    const served = await (ctx.storage as LocalStorage).handle(new Request('http://x'), url.split('/').at(-1)!);
    expect(served.status).toBe(404);
    const left = JSON.stringify([
      await ctx.sql`select * from projects where id = ${film.id}`, await ctx.sql`select * from revisions where project_id = ${film.id}`,
      await ctx.sql`select * from assets where project_id = ${film.id}`, await ctx.sql`select * from jobs where project_id = ${film.id}`, await ctx.sql`select * from orders where id = ${orderId}`,
    ]);
    expect(left).not.toMatch(/Mom|Dani|plate|p0\.jpg/);
    expect(await count('orders', `id = '${orderId}' and payment_state = 'paid'`)).toBe(1);
  });

  it('cannot bring back a film deleted during its render', async () => {
    const { orderId, film } = await buy();
    await drain(ctx);
    const rev = await change(film.id, 'Never seen.');
    await submitCorrection(ctx, user, orderId, rev.id);
    render.mockImplementationOnce(async (o) => {
      // Retention or an operator can close a project at any moment, including this one.
      await ctx.sql`update projects set deleted_at = now(), draft = null where id = ${film.id}`;
      await fakeRender(o);
    });
    await drain(ctx, HEAVY);
    expect((await ctx.storage.list(`projects/${film.id}/`)).filter((k) => k.endsWith('.mp4'))).toHaveLength(1);
    expect(await count('exports', `order_id = '${orderId}' and state = 'ready'`)).toBe(1);
  });

  it('closes an open payment page on deletion, and keeps the film if it was just paid', async () => {
    const a = await readyFilm(ctx, user);
    const open = await checkout(ctx, user, a);
    await deleteProject(ctx, user, a.id);
    expect((await open.demo.retrieve(open.session)).status).toBe('expired');
    const b = await readyFilm(ctx, user);
    const paid = await checkout(ctx, user, b);
    await paid.demo.pay(paid.session);
    await expect(deleteProject(ctx, user, b.id)).rejects.toMatchObject({ code: 'order_in_progress' });
    expect(await stateOf(ctx, user, paid.orderId)).toBe('queued');
  });

  it('refunds, stops the render and ends downloads', async () => {
    const { orderId, film } = await buy();
    await operatorAct(ctx, user, orderId, { action: 'refund', seen: 0 });
    expect(await count('jobs', `project_id = '${film.id}' and type = 'render_export' and state = 'cancelled'`)).toBe(1);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
    await expect(downloadUrl(ctx, user, orderId)).rejects.toMatchObject({ code: 'not_entitled' });
    await deleteProject(ctx, user, film.id);
  });

  it('deletes on the promised day, after one reminder, but never while a paid film is being made', async () => {
    const done = await buy();
    await drain(ctx);
    await ctx.sql`update projects set expires_at = now() + interval '2 days' where id = ${done.film.id}`;
    await runMaintenance(ctx);
    await runMaintenance(ctx);
    await drain(ctx, LIGHT);
    expect((await env.mail()).filter((m) => m.to === user.email && m.subject === 'Save your film before we delete it')).toHaveLength(1);
    const making = await buy();
    await ctx.sql`update projects set expires_at = now() - interval '1 minute' where id in ${ctx.sql([done.film.id, making.film.id])}`;
    await runMaintenance(ctx);
    expect(await count('projects', `id = '${done.film.id}' and deleted_at is not null`)).toBe(1);
    expect(await count('projects', `id = '${making.film.id}' and deleted_at is null`)).toBe(1);
  });
});
