import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { claim, connect } from '@memoryfilm/db';
import { migrate } from '@memoryfilm/db/migrate';
import { LIMITS } from '@memoryfilm/contracts';
import {
  ProviderError, accountView, answerCase, closeAccount, confirmOperator, createProject, deleteProject, downloadUrl, enrollOperator, exportAccount, handlePaymentWebhook, honorDeletions, intake, openCase,
  operatorAct, orderView, reconcile, requestCode, runMaintenance, signOutEverywhere, startCheckout, totp, userFromToken, verifyCode,
} from '@memoryfilm/services';
import type { Ctx, DemoPayments, User } from '@memoryfilm/services';
import { HEAVY, LIGHT, drain } from '../../apps/worker/src/runner.ts';
import { renderFilm } from '../../apps/worker/src/media/render.ts';
import { checkout, fakeRender, readyFilm, signIn, startContext, stateOf } from './harness.ts';

vi.mock('../../apps/worker/src/media/render.ts', () => ({ renderFilm: vi.fn() }));
const render = vi.mocked(renderFilm);

let env: Awaited<ReturnType<typeof startContext>>;
let ctx: Ctx;
let user: User;
let demo: DemoPayments;
let n = 0;
beforeAll(async () => {
  env = await startContext({}, { OPERATOR_EMAILS: 'boss@example.com', AUTO_REFUND_DAILY_LIMIT: '3' });
  ctx = env.ctx;
  demo = ctx.payments as DemoPayments;
});
afterAll(() => env.stop());
beforeEach(async () => {
  await ctx.sql`truncate orders, exports, jobs, notifications, alerts, support_cases, operator_log, early_refunds, payment_events, rate_limits cascade`;
  await rm(`${env.dataDir}/demo-payments`, { recursive: true, force: true });
  render.mockReset().mockImplementation(fakeRender as never);
  user = await signIn(ctx, `person${n++}@example.com`);
});

const send = (type: string, object: Record<string, unknown>) => {
  const e = demo.sign(type, object);
  return handlePaymentWebhook(ctx, e.raw, e.signature);
};
const pay = async (session: string) => {
  const e = await demo.pay(session);
  await handlePaymentWebhook(ctx, e.raw, e.signature);
};
const buy = async (who = user) => {
  const film = await readyFilm(ctx, who);
  const c = await checkout(ctx, who, film);
  await pay(c.session);
  const [row] = await ctx.sql<{ payment_id: string }[]>`select payment_id from orders where id = ${c.orderId}`;
  return { film, ...c, payment: row!.payment_id };
};
const subjects = async (who = user) => {
  await drain(ctx, LIGHT);
  return (await env.mail()).filter((m) => m.to === who.email).map((m) => m.subject);
};
const alerts = async () => (await ctx.sql<{ kind: string }[]>`select kind from alerts where resolved_at is null order by kind`).map((a) => a.kind);

describe('what was sold', () => {
  it('is copied onto the order and cannot be changed later', async () => {
    const { orderId } = await buy();
    const view = await orderView(ctx, user, orderId);
    expect(view).toMatchObject({ amountCents: 1000, refundedCents: 0, offer: { priceCents: 1000, currency: 'usd', width: 1920, height: 1080, corrections: 1, version: 1 } });
    expect(new Date(view.dueAt!).getTime() - new Date(view.paidAt!).getTime()).toBe(LIMITS.deliverHours * 3600_000);
    await expect(ctx.sql`update orders set amount_cents = 900 where id = ${orderId}`).rejects.toThrow(/frozen/);
    await expect(ctx.sql`update orders set offer = offer || '{"corrections": 0}' where id = ${orderId}`).rejects.toThrow(/frozen/);
  });

  it('is confirmed by email with the amount, the terms and a deadline', async () => {
    const { orderId } = await buy();
    const { reference } = await orderView(ctx, user, orderId);
    expect(await subjects()).toContain(`Order ${reference} confirmed`);
    const mail = (await env.mail()).find((m) => m.subject === `Order ${reference} confirmed`)!;
    expect(mail.text).toContain('$10.00');
    expect(mail.text).toContain('It does not renew');
    expect(mail.text).toContain(`/orders/${orderId}`);
    expect(mail.text).not.toMatch(/Mom|Dani|plate/);
  });
});

describe('refunds', () => {
  it('adds up partial refunds, ignores repeats and old totals, and keeps the film until all of it is returned', async () => {
    const { orderId, payment } = await buy();
    await drain(ctx, HEAVY);
    await operatorAct(ctx, user, orderId, { action: 'refund', cents: 400, seen: 0 });
    await send('charge.refunded', { payment_intent: payment, amount_refunded: 400, refunded: false });
    await send('charge.refunded', { payment_intent: payment, amount_refunded: 100, refunded: false });
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'ready', refundedCents: 400, downloadable: true });
    await expect(operatorAct(ctx, user, orderId, { action: 'refund', cents: 700, seen: 400 })).rejects.toMatchObject({ code: 'refund_too_large' });
    await operatorAct(ctx, user, orderId, { action: 'refund', seen: 400 });
    expect(await orderView(ctx, user, orderId)).toMatchObject({ state: 'refunded', refundedCents: 1000, downloadable: false });
    expect(await demo.payment(payment)).toEqual({ amountCents: 1000, refundedCents: 1000 });
    expect((await subjects()).filter((s) => s.startsWith('Part of') || s.startsWith('Your refund'))).toHaveLength(2);
  });

  it('honors a refund that is reported before its payment', async () => {
    const film = await readyFilm(ctx, user);
    const { session, orderId } = await checkout(ctx, user, film);
    const event = await demo.pay(session);
    const { paymentId } = await demo.retrieve(session);
    await demo.refund(paymentId!, 'k', 1000);
    await send('charge.refunded', { payment_intent: paymentId, amount_refunded: 1000, refunded: true });
    await handlePaymentWebhook(ctx, event.raw, event.signature);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
    expect(await drain(ctx, HEAVY)).toBe(0);
  });

  it('is finished later, exactly once, when the processor goes down halfway', async () => {
    const { orderId, payment } = await buy();
    const refund = vi.spyOn(demo, 'refund').mockRejectedValueOnce(new ProviderError('stripe_unreachable', true));
    await operatorAct(ctx, user, orderId, { action: 'refund', seen: 0 });
    expect(await ctx.sql`select payment_state from orders where id = ${orderId}`).toEqual([{ payment_state: 'refund_requested' }]);
    await expect(downloadUrl(ctx, user, orderId)).rejects.toMatchObject({ code: 'not_entitled' });
    await runMaintenance(ctx);
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
    expect(await demo.payment(payment)).toMatchObject({ refundedCents: 1000 });
    expect(refund).toHaveBeenCalledTimes(2);
    refund.mockRestore();
  });

  it('does not send a partial refund again when only its reply was lost', async () => {
    const { orderId, payment } = await buy();
    const real = demo.payment.bind(demo);
    const status = vi.spyOn(demo, 'payment').mockImplementationOnce(real).mockRejectedValueOnce(new ProviderError('stripe_unreachable', true));
    await expect(operatorAct(ctx, user, orderId, { action: 'refund', cents: 400, seen: 0 })).rejects.toBeInstanceOf(ProviderError);
    status.mockRestore();
    // The page is still open. Before the notice arrives, and after it, pressing the button again must not add 400.
    await expect(operatorAct(ctx, user, orderId, { action: 'refund', cents: 400, seen: 0 })).rejects.toMatchObject({ code: 'refund_changed' });
    await send('charge.refunded', { payment_intent: payment, amount_refunded: 400, refunded: false });
    await expect(operatorAct(ctx, user, orderId, { action: 'refund', cents: 400, seen: 0 })).rejects.toMatchObject({ code: 'refund_changed' });
    expect(await demo.payment(payment)).toMatchObject({ refundedCents: 400 });
  });

  it('asks again with a new key only after the processor clearly refused', async () => {
    const { orderId } = await buy();
    const keys: string[] = [];
    const real = demo.refund.bind(demo);
    const answers = [new ProviderError('stripe_unreachable', true), new ProviderError('stripe_500', true)];
    const refund = vi.spyOn(demo, 'refund').mockImplementation(async (id, key, cents) => { keys.push(key); const e = answers.shift(); if (e) throw e; return real(id, key, cents); });
    await operatorAct(ctx, user, orderId, { action: 'refund', seen: 0 });
    await runMaintenance(ctx);
    await runMaintenance(ctx);
    refund.mockRestore();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
  });

  it('is never lost when it is reported at the same moment as its payment', async () => {
    for (let i = 0; i < 6; i++) {
      const who = await signIn(ctx, `race${n++}@example.com`);
      const { session, orderId } = await checkout(ctx, who, await readyFilm(ctx, who));
      const event = await demo.pay(session);
      const { paymentId } = await demo.retrieve(session);
      await demo.refund(paymentId!, 'k', 1000);
      await Promise.all([handlePaymentWebhook(ctx, event.raw, event.signature), send('charge.refunded', { payment_intent: paymentId, amount_refunded: 1000, refunded: true })]);
      expect(await stateOf(ctx, who, orderId)).toBe('refunded');
    }
  });

  it('happens by itself when a film misses its deadline, and not a minute before', async () => {
    const { orderId, payment } = await buy();
    await ctx.sql`update orders set due_at = now() + interval '1 minute' where id = ${orderId}`;
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('queued');
    await ctx.sql`update orders set due_at = now() - interval '1 second' where id = ${orderId}`;
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
    expect(await demo.payment(payment)).toMatchObject({ refundedCents: 1000 });
    expect(await drain(ctx, HEAVY)).toBe(0);
    await subjects();
    expect((await env.mail()).find((m) => m.to === user.email && m.subject.startsWith('Your refund'))!.text).toContain('could not finish your film within 24 hours');
  });

  it('never refunds a delivered film just because its deadline has passed', async () => {
    const { orderId } = await buy();
    await drain(ctx, HEAVY);
    await ctx.sql`update orders set due_at = now() - interval '9 days' where id = ${orderId}`;
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('ready');
  });

  it('returns a second payment for the same film and leaves the first alone', async () => {
    const film = await readyFilm(ctx, user);
    const first = await checkout(ctx, user, film);
    // As if our expiry notice was wrong and the old page could still be paid.
    await ctx.sql`update orders set payment_state = 'expired' where id = ${first.orderId}`;
    const second = await checkout(ctx, user, film);
    await pay(second.session);
    await pay(first.session);
    expect(await ctx.sql`select 1 from exports`).toHaveLength(1);
    expect(await reconcile(ctx)).toMatchObject([{ kind: 'charged_twice', orderId: first.orderId }, { kind: 'waiting', orderId: second.orderId }]);
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, first.orderId)).toBe('refunded');
    expect(await stateOf(ctx, user, second.orderId)).toBe('queued');
    expect((await reconcile(ctx)).map((f) => f.kind)).toEqual(['waiting']);
  });

  it('stops refunding by itself at the daily limit and calls for a person', async () => {
    const late = [];
    for (let i = 0; i < 4; i++) late.push(await buy(await signIn(ctx, `late${i}@example.com`)));
    await ctx.sql`update orders set due_at = now() - interval '1 minute'`;
    await runMaintenance(ctx);
    await runMaintenance(ctx);
    expect(await ctx.sql`select 1 from orders where payment_state = 'refunded'`).toHaveLength(3);
    expect(await alerts()).toContain('refund_limit');
    expect((await intake(ctx)).closed).toBe('overdue');
    expect(late).toHaveLength(4);
  });
});

describe('disputes', () => {
  it('ends downloads when lost, and an older notice cannot undo that', async () => {
    const { orderId, payment } = await buy();
    await drain(ctx, HEAVY);
    await send('charge.dispute.created', { payment_intent: payment, status: 'needs_response' });
    expect(await alerts()).toContain('dispute');
    expect((await orderView(ctx, user, orderId)).downloadable).toBe(true);
    await send('charge.dispute.closed', { payment_intent: payment, status: 'lost' });
    await send('charge.dispute.created', { payment_intent: payment, status: 'needs_response' });
    expect((await orderView(ctx, user, orderId)).downloadable).toBe(false);
    await expect(downloadUrl(ctx, user, orderId)).rejects.toMatchObject({ code: 'not_entitled' });
  });
});

describe('disputes and refunds together', () => {
  it('leaves a disputed payment to the bank, and pays what is owed once the dispute is won', async () => {
    const { orderId, payment } = await buy();
    await send('charge.dispute.created', { payment_intent: payment, status: 'needs_response' });
    await expect(operatorAct(ctx, user, orderId, { action: 'refund', seen: 0 })).rejects.toMatchObject({ code: 'disputed' });
    await ctx.sql`update orders set due_at = now() - interval '1 minute' where id = ${orderId}`;
    await runMaintenance(ctx);
    expect(await demo.payment(payment)).toMatchObject({ refundedCents: 0 });
    await send('charge.dispute.closed', { payment_intent: payment, status: 'won' });
    await runMaintenance(ctx);
    expect(await stateOf(ctx, user, orderId)).toBe('refunded');
  });

  it('does not trap the customer when a dispute is lost before delivery', async () => {
    const { payment, film } = await buy();
    await send('charge.dispute.created', { payment_intent: payment, status: 'needs_response' });
    await send('charge.dispute.closed', { payment_intent: payment, status: 'lost' });
    await deleteProject(ctx, user, film.id);
    await closeAccount(ctx, user, user.email);
  });
});

describe('taking new orders', () => {
  const attempt = async () => {
    const film = await readyFilm(ctx, await signIn(ctx, `new${n++}@example.com`));
    const [owner] = await ctx.sql<{ id: string; email: string }[]>`select u.id, u.email from users u join projects p on p.owner_id = u.id where p.id = ${film.id}`;
    return startCheckout(ctx, { ...owner!, operator: false, operatorReady: false }, film.id, { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! });
  };

  it('stops while renders keep failing and starts again after one succeeds', async () => {
    render.mockRejectedValue(new Error('no browser'));
    const orders = [];
    for (let i = 0; i < 3; i++) {
      orders.push(await buy(await signIn(ctx, `fail${n++}@example.com`)));
      for (let t = 0; t < 3; t++) { await drain(ctx, HEAVY); await ctx.sql`update jobs set run_after = now() where state = 'queued'`; }
    }
    expect((await intake(ctx)).closed).toBe('failing');
    await expect(attempt()).rejects.toMatchObject({ code: 'checkout_paused', message: expect.stringContaining('have not been charged') });
    expect(await alerts()).toContain('checkout_closed');
    render.mockReset().mockImplementation(fakeRender as never);
    await operatorAct(ctx, user, orders[0]!.orderId, { action: 'retry' });
    await drain(ctx, HEAVY);
    expect((await intake(ctx)).closed).toBeNull();
    expect((await attempt()).url).toContain('/demo-checkout/');
    await runMaintenance(ctx);
    expect(await alerts()).not.toContain('checkout_closed');
  });

  it('stops when no worker is alive, or the line is too long', async () => {
    const { orderId } = await buy();
    expect((await intake(ctx)).closed).toBeNull();
    await ctx.sql`update jobs set run_after = now() - interval '31 minutes' where type = 'render_export'`;
    expect((await intake(ctx)).closed).toBe('no_worker');
    await claim(ctx.sql, HEAVY);
    expect((await intake(ctx)).closed).toBeNull();
    const [e] = await ctx.sql<{ revision_id: string }[]>`select revision_id from exports where order_id = ${orderId}`;
    await ctx.sql`insert into exports (order_id, revision_id, edition, state, render_ms, completed_at) values (${orderId}, ${e!.revision_id}, 2, 'ready', ${7 * 3600_000}, now())`;
    expect((await intake(ctx)).closed).toBe('too_busy');
  });

  it('tells a waiting buyer how many films are ahead', async () => {
    const first = await buy();
    const other = await signIn(ctx, 'second@example.com');
    const second = await buy(other);
    expect(await orderView(ctx, user, first.orderId)).toMatchObject({ ahead: 0, waitMinutes: 4 });
    expect(await orderView(ctx, other, second.orderId)).toMatchObject({ ahead: 1, waitMinutes: 8 });
  });
});

describe('reconciling', () => {
  it('finds a payment nobody told us about, and applies it only when asked', async () => {
    const film = await readyFilm(ctx, user);
    const { session, orderId } = await checkout(ctx, user, film);
    await demo.pay(session);
    expect((await reconcile(ctx)).map((f) => f.kind)).toEqual(['payment_not_applied']);
    expect(await ctx.sql`select payment_state from orders where id = ${orderId}`).toEqual([{ payment_state: 'pending' }]);
    await reconcile(ctx, { repair: true });
    expect((await reconcile(ctx)).map((f) => f.kind)).toEqual(['waiting']);
    await drain(ctx);
    expect(await reconcile(ctx, { files: true })).toEqual([]);
  });

  it('finds lost work, missing files and mismatched refunds', async () => {
    const { orderId, payment, film } = await buy();
    await ctx.sql`delete from jobs where type = 'render_export'`;
    expect((await reconcile(ctx)).filter((f) => f.urgent).map((f) => f.kind)).toEqual(['film_without_job']);
    await ctx.sql`update exports set state = 'failed'`;
    await operatorAct(ctx, user, orderId, { action: 'retry' });
    await drain(ctx, HEAVY);
    await ctx.storage.removePrefix(`projects/${film.id}/exports/`);
    await demo.refund(payment, 'outside', 250);
    expect((await reconcile(ctx, { files: true })).map((f) => f.kind).sort()).toEqual(['file_missing', 'refund_differs_from_processor']);
  });
});

describe('accounts', () => {
  it('keeps the record of an order after its film is deleted, for its owner only', async () => {
    const { orderId, film } = await buy();
    await drain(ctx, HEAVY);
    await deleteProject(ctx, user, film.id);
    expect(await orderView(ctx, user, orderId)).toMatchObject({ filmDeleted: true, downloadable: false, correction: 'closed', amountCents: 1000 });
    expect((await accountView(ctx, user)).orders).toMatchObject([{ id: orderId, filmDeleted: true }]);
    const stranger = await signIn(ctx, 'stranger@example.com');
    await expect(orderView(ctx, stranger, orderId)).rejects.toMatchObject({ status: 404 });
    await expect(openCase(ctx, stranger, orderId, { kind: 'other', message: '' })).rejects.toMatchObject({ status: 404 });
    expect((await accountView(ctx, stranger)).orders).toEqual([]);
  });

  it('exports what we hold, with working links and nobody else’s data', async () => {
    const { film } = await buy();
    const data = await exportAccount(ctx, user);
    expect(data.films).toHaveLength(1);
    expect(data.films[0]!.files.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(data)).toContain('extra plate');
    expect(new URL(data.films[0]!.files[0]!.link).pathname).toMatch(/^\/api\/storage\//);
    expect((await exportAccount(ctx, await signIn(ctx, 'nobody@example.com'))).films).toEqual([]);
    expect(film.id).toBe(data.films[0]!.id);
  });

  it('cannot be closed while a paid film is owed, then erases the person and keeps the books', async () => {
    const { orderId } = await buy();
    await expect(closeAccount(ctx, user, user.email)).rejects.toMatchObject({ code: 'order_in_progress' });
    await drain(ctx);
    await openCase(ctx, user, orderId, { kind: 'wrong', message: 'Rosa is spelled wrong' });
    await expect(closeAccount(ctx, user, 'other@example.com')).rejects.toMatchObject({ code: 'wrong_email' });
    await closeAccount(ctx, user, user.email);
    await drain(ctx, LIGHT);
    const rest = JSON.stringify([await ctx.sql`select * from users where id = ${user.id}`, await ctx.sql`select * from orders where id = ${orderId}`, await ctx.sql`select * from support_cases`,
      await ctx.sql`select * from login_codes where email = ${user.email}`, await ctx.sql`select * from sessions where user_id = ${user.id}`, await ctx.sql`select draft from projects where owner_id = ${user.id}`]);
    expect(rest).not.toContain(user.email);
    expect(rest).not.toMatch(/Rosa|Mom|Dani|plate/);
    expect(await ctx.sql`select amount_cents from orders where id = ${orderId}`).toEqual([{ amount_cents: 1000 }]);
    expect((await signIn(ctx, user.email)).id).not.toBe(user.id);
  });

  it('changes nothing when closing fails partway, and never erases the account later', async () => {
    const { orderId, film } = await buy();
    await drain(ctx, HEAVY);
    await ctx.sql`insert into exports (order_id, revision_id, edition) select order_id, revision_id, 2 from exports where order_id = ${orderId}`;
    const spare = await createProject(ctx, user, { recipientName: 'Spare', spokenName: '', creatorName: '', pov: 'I' });
    await expect(closeAccount(ctx, user, user.email)).rejects.toMatchObject({ code: 'order_in_progress' });
    expect(await ctx.sql`select id from projects where id in ${ctx.sql([film.id, spare.id])} and deleted_at is null`).toHaveLength(2);
    await ctx.sql`update exports set state = 'ready', completed_at = now() where edition = 2`;
    const put = vi.spyOn(ctx.storage, 'put').mockImplementation(async (key) => { if (key.includes('/account-')) throw new ProviderError('storage_failed', true); });
    await expect(closeAccount(ctx, user, user.email)).rejects.toBeInstanceOf(ProviderError);
    put.mockRestore();
    expect((await honorDeletions(ctx)).accounts).toBe(0);
    expect((await accountView(ctx, user)).email).toBe(user.email);
    // A stale record does not touch someone who has signed in since.
    await ctx.storage.put(`deletions/${new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)}/account-${user.id}`, Buffer.from('x'), 'text/plain');
    expect((await honorDeletions(ctx)).accounts).toBe(0);
  });

  it('does not hand out a refunded film through the data download', async () => {
    const { orderId } = await buy();
    await drain(ctx, HEAVY);
    await operatorAct(ctx, user, orderId, { action: 'refund', seen: 0 });
    expect(JSON.stringify(await exportAccount(ctx, user))).not.toContain('"kind":"export"');
  });

  it('signs out every device', async () => {
    const { demoCode } = await requestCode(ctx, user.email, 'x');
    const { token } = await verifyCode(ctx, user.email, demoCode!, 'x');
    expect(await userFromToken(ctx, token)).not.toBeNull();
    await signOutEverywhere(ctx, user);
    expect(await userFromToken(ctx, token)).toBeNull();
  });

  it('stays deleted when an older database backup is restored', async () => {
    const { film } = await buy();
    await drain(ctx, HEAVY);
    const [project] = await ctx.sql`select * from projects where id = ${film.id}`;
    await deleteProject(ctx, user, film.id);
    await drain(ctx, LIGHT);
    // What a restore does: the row comes back as it was before the deletion.
    await ctx.sql`update projects set deleted_at = null, purged_at = null, draft = ${ctx.sql.json(project!.draft)} where id = ${film.id}`;
    expect(await honorDeletions(ctx)).toEqual({ films: 1, accounts: 0 });
    await drain(ctx, LIGHT);
    expect(await ctx.sql`select draft from projects where id = ${film.id} and deleted_at is not null`).toEqual([{ draft: null }]);
    expect(await honorDeletions(ctx)).toEqual({ films: 0, accounts: 0 });
  });
});

describe('asking for help', () => {
  it('reaches the operator once, is answered by email, and shows on the order', async () => {
    const { orderId } = await buy();
    await openCase(ctx, user, orderId, { kind: 'wrong', message: 'The year is wrong.' });
    await expect(openCase(ctx, user, orderId, { kind: 'other', message: 'Hello?' })).rejects.toMatchObject({ code: 'case_open' });
    expect(await alerts()).toEqual(['customer_message']);
    await operatorAct(ctx, user, orderId, { action: 'answer', number: 1, reply: 'We added a correction for you.' });
    await expect(answerCase(ctx, orderId, 1, 'Again')).rejects.toMatchObject({ code: 'case_closed' });
    expect(await alerts()).toEqual([]);
    expect((await orderView(ctx, user, orderId)).cases).toMatchObject([{ number: 1, state: 'answered', reply: 'We added a correction for you.' }]);
    expect(await subjects()).toContain('An answer about your order');
    expect(await ctx.sql`select action, order_id from operator_log`).toEqual([{ action: 'answer', order_id: orderId }]);
  });
});

describe('operators', () => {
  it('matches the published authenticator test values', () => {
    const secret = Buffer.from('12345678901234567890');
    expect([59, 1111111109, 1234567890, 20000000000].map((t) => totp(secret, Math.floor(t / 30)))).toEqual(['287082', '081804', '005924', '353130']);
  });

  it('need a fresh code in each session, and a code works once', async () => {
    const login = async () => {
      const { demoCode } = await requestCode(ctx, 'boss@example.com', 'x');
      return (await verifyCode(ctx, 'boss@example.com', demoCode!, 'x')).token;
    };
    await expect(enrollOperator(ctx, user.email)).rejects.toThrow(/not in OPERATOR_EMAILS/);
    const token = await login();
    const boss = (await userFromToken(ctx, token))!;
    expect(boss).toMatchObject({ operator: true, operatorReady: false });
    await expect(confirmOperator(ctx, boss, token, '000000')).rejects.toMatchObject({ code: 'bad_code' });
    const { key } = await enrollOperator(ctx, 'boss@example.com');
    const bits = [...key].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
    const secret = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    const now = Date.now();
    const code = totp(secret, Math.floor(now / 30_000));
    await confirmOperator(ctx, boss, token, code, now);
    expect(await userFromToken(ctx, token)).toMatchObject({ operatorReady: true });
    const second = await login();
    expect(await userFromToken(ctx, second)).toMatchObject({ operatorReady: false });
    await expect(confirmOperator(ctx, boss, second, code, now)).rejects.toMatchObject({ code: 'bad_code' });
    await expect(confirmOperator(ctx, user, token, code, now)).rejects.toMatchObject({ status: 404 });
    await ctx.sql`update sessions set operator_until = now() - interval '1 second'`;
    expect(await userFromToken(ctx, token)).toMatchObject({ operator: true, operatorReady: false });
  });
});

describe('upgrading', () => {
  it('keeps paid, refunded and disputed orders from the first release', async () => {
    const name = `mf_test_up_${randomUUID().slice(0, 8)}`;
    await ctx.sql.unsafe(`create database ${name}`);
    const url = new URL(ctx.config.DATABASE_URL);
    url.pathname = `/${name}`;
    const old = connect(url.href);
    try {
      await old.unsafe(await readFile('packages/db/migrations/0001_init.sql', 'utf8'));
      await old`create table schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
      await old`insert into schema_migrations (name) values ('0001_init.sql')`;
      const [u] = await old<{ id: string }[]>`insert into users (email) values ('old@example.com') returning id`;
      for (const [ref, state, disputed] of [['MF-A', 'paid', false], ['MF-B', 'refunded', false], ['MF-C', 'paid', true], ['MF-D', 'pending', false]] as const) {
        const [p] = await old<{ id: string }[]>`insert into projects (owner_id, draft, expires_at) values (${u!.id}, '{}', now()) returning id`;
        const [r] = await old<{ id: string }[]>`insert into revisions (project_id, revision_number, project_version) values (${p!.id}, 1, 1) returning id`;
        await old`insert into orders (reference, owner_id, project_id, revision_id, checkout_expires_at, amount_cents, currency, payment_state, paid_at, disputed_at)
          values (${ref}, ${u!.id}, ${p!.id}, ${r!.id}, now(), 1000, 'usd', ${state}, ${state === 'pending' ? null : new Date()}, ${disputed ? new Date() : null})`;
      }
      expect(await migrate(old)).toEqual(['0002_release.sql']);
      const rows = await old<Record<string, unknown>[]>`select reference, payment_state, refunded_cents, dispute_state, offer->>'priceCents' as price, due_at = paid_at + interval '24 hours' as due from orders order by reference`;
      expect(rows).toEqual([
        { reference: 'MF-A', payment_state: 'paid', refunded_cents: 0, dispute_state: null, price: '1000', due: true },
        { reference: 'MF-B', payment_state: 'refunded', refunded_cents: 1000, dispute_state: null, price: '1000', due: true },
        { reference: 'MF-C', payment_state: 'paid', refunded_cents: 0, dispute_state: 'open', price: '1000', due: true },
        { reference: 'MF-D', payment_state: 'pending', refunded_cents: 0, dispute_state: null, price: '1000', due: null },
      ]);
      expect(await migrate(old)).toEqual([]);
      // The previous version, which knows nothing about offers, can still open a checkout after a rollback.
      const [again] = await old<{ price: string }[]>`
        insert into orders (reference, owner_id, project_id, revision_id, checkout_expires_at, amount_cents, currency)
        select 'MF-E', owner_id, project_id, revision_id, now(), 1000, 'usd' from orders where reference = 'MF-A' returning offer->>'priceCents' as price`;
      expect(again!.price).toBe('1000');
    } finally {
      await old.end();
      await ctx.sql.unsafe(`drop database ${name} with (force)`);
    }
  });
});
