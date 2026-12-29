import { OFFER, TERMS_VERSION } from '@memoryfilm/contracts';
import type { AccountView, Draft, Offer, OrderState, OrderView } from '@memoryfilm/contracts';
import { enqueue, json } from '@memoryfilm/db';
import type { Db, Tx } from '@memoryfilm/db';
import { AppError, ProviderError } from '../errors.ts';
import { CHECKOUT_MINUTES, CHECKOUT_MIN_MINUTES } from '../payments.ts';
import type { SessionStatus } from '../payments.ts';
import { newReference } from '../tokens.ts';
import type { User } from './auth.ts';
import { raiseAlert, track } from './context.ts';
import type { Ctx } from './context.ts';
import { ownedProject } from './projects.ts';

export type OrderRow = {
  id: string; reference: string; owner_id: string; project_id: string; revision_id: string; checkout_session_id: string | null;
  checkout_url: string | null; checkout_expires_at: Date; checkout_attempt: number; payment_id: string | null; amount_cents: number; currency: string;
  payment_state: 'pending' | 'paid' | 'expired' | 'refund_requested' | 'refunded'; duplicate: boolean; correction_deadline: Date | null;
  corrections_allowed: number; paid_at: Date | null; due_at: Date | null; created_at: Date; offer: Offer; refunded_cents: number; refund_reason: string | null;
  dispute_state: 'open' | 'won' | 'lost' | null; refund_attempt: number;
};
export type ExportRow = {
  id: string; order_id: string; revision_id: string; edition: number; round: number; asset_id: string | null; error_code: string | null;
  state: 'queued' | 'rendering' | 'checking' | 'ready' | 'failed'; bytes: number | null; completed_at: Date | null; created_at: Date;
};

export async function queueRender(tx: Tx, order: Pick<OrderRow, 'id' | 'project_id'>, exportId: string, round: number) {
  await enqueue(tx, { type: 'render_export', dedupeKey: `render:${exportId}:${round}`, projectId: order.project_id, payload: { exportId, round }, priority: 100 });
}

export async function queueNotice(tx: Tx, order: Pick<OrderRow, 'id'>, kind: string, edition = 0) {
  const [row] = await tx<{ id: string }[]>`
    insert into notifications (order_id, kind, edition) values (${order.id}, ${kind}, ${edition}) on conflict do nothing returning id`;
  // No project id: a refund or deletion must not cancel mail that explains it.
  if (row) await enqueue(tx, { type: 'send_email', dedupeKey: `email:${row.id}`, payload: { notificationId: row.id }, priority: 40 });
}

/* ---------- checkout ---------- */

export async function startCheckout(
  ctx: Ctx, user: User, projectId: string, input: { revisionId: string; manifestDigest: string; ref?: string },
): Promise<{ url: string }> {
  if (ctx.config.CHECKOUTS_PAUSED)
    throw new AppError(503, 'checkout_paused', 'We have paused new orders while we fix a problem. Your film is saved.');
  await ownedProject(ctx.sql, user, projectId);
  const { closed } = await intake(ctx);
  if (closed) {
    await raiseAlert(ctx.sql, 'checkout_closed', `${closed}:${new Date().toISOString().slice(0, 10)}`);
    throw new AppError(503, 'checkout_paused', 'We are catching up on films people have already paid for, so new orders are paused. You have not been charged and your film is saved. Please try again later today.');
  }
  // A film has one open checkout. Close any for an older version, or one about to end, before opening another.
  const stale = await ctx.sql<OrderRow[]>`
    select * from orders where project_id = ${projectId} and payment_state = 'pending'
      and (revision_id <> ${input.revisionId} or (checkout_session_id is not null and checkout_expires_at < now() + interval '3 minutes'))`;
  for (const o of stale) await closeCheckout(ctx, o);

  const picked = await ctx.sql.begin(async (tx) => {
    const p = await ownedProject(tx, user, projectId, true);
    const [rev] = await tx<{ state: string; manifest_digest: string; project_version: number }[]>`
      select state, manifest_digest, project_version from revisions where id = ${input.revisionId} and project_id = ${projectId}`;
    if (!rev || rev.state !== 'ready' || rev.manifest_digest !== input.manifestDigest || p.current_revision_id !== input.revisionId || rev.project_version !== p.version)
      throw new AppError(409, 'preview_stale', 'The film changed since this preview. Watch the updated preview before paying.');
    const [paid] = await tx<OrderRow[]>`select * from orders where project_id = ${projectId} and payment_state in ('paid', 'refund_requested') order by paid_at limit 1`;
    if (paid) return { paid };
    const [open] = await tx<OrderRow[]>`select * from orders where project_id = ${projectId} and payment_state = 'pending'`;
    if (open && open.revision_id !== input.revisionId) throw new AppError(409, 'checkout_busy', 'Another checkout for this film just opened. Please try again.');
    if (open) {
      // Never sent to the processor, or the reply was lost. Too little time is left to reuse it as it is.
      const [renewed] = await tx<OrderRow[]>`
        update orders set checkout_attempt = checkout_attempt + 1, checkout_expires_at = date_trunc('second', now()) + make_interval(mins => ${CHECKOUT_MINUTES})
        where id = ${open.id} and checkout_session_id is null and checkout_expires_at < now() + make_interval(mins => ${CHECKOUT_MIN_MINUTES}) returning *`;
      return { order: renewed ?? open };
    }
    const [order] = await tx<OrderRow[]>`
      insert into orders (reference, owner_id, project_id, revision_id, amount_cents, currency, offer, corrections_allowed, terms_version, referral, checkout_expires_at)
      values (${newReference()}, ${user.id}, ${projectId}, ${input.revisionId}, ${OFFER.priceCents}, ${OFFER.currency}, ${json(tx, OFFER)}, ${OFFER.corrections}, ${TERMS_VERSION}, ${input.ref ?? null},
        date_trunc('second', now()) + make_interval(mins => ${CHECKOUT_MINUTES})) returning *`;
    await track(ctx, tx, 'checkout_started', { projectId });
    return { order: order! };
  });
  if (picked.paid) return { url: `${ctx.config.APP_URL}/orders/${picked.paid.id}` };
  const { order } = picked;
  if (order.checkout_url) return { url: order.checkout_url };
  // The same order and attempt always produce the same session, so a crash after this line is safe to repeat.
  const session = await ctx.payments.createCheckout({
    orderId: order.id, projectId, email: user.email, name: order.offer.name, amountCents: order.amount_cents, currency: order.currency,
    expiresAt: order.checkout_expires_at, attempt: order.checkout_attempt,
  }).catch((e: unknown) => {
    if (e instanceof ProviderError) throw new AppError(503, 'checkout_unavailable', 'Payments are not responding. You have not been charged. Please try again.');
    throw e;
  });
  await ctx.sql`
    update orders set checkout_session_id = ${session.sessionId}, checkout_url = ${session.url}, checkout_expires_at = ${session.expiresAt}
    where id = ${order.id}`;
  return { url: session.url };
}

/** Applies what the processor says about a session. Safe to repeat any number of times. */
export async function applySession(ctx: Ctx, tx: Tx, session: SessionStatus): Promise<void> {
  if (session.paymentId) await lockPayment(tx, session.paymentId);
  const [order] = await tx<OrderRow[]>`
    select * from orders where checkout_session_id = ${session.sessionId}
      or (id::text = ${session.orderId ?? ''} and checkout_session_id is null) for update`;
  if (!order) {
    if (session.paid) await raiseAlert(tx, 'payment_without_order', session.sessionId);
    return;
  }
  if (!session.paid) {
    if (session.status === 'expired') await tx`update orders set payment_state = 'expired' where id = ${order.id} and payment_state = 'pending'`;
    return;
  }
  if (order.payment_state !== 'pending' && order.payment_state !== 'expired') return;
  if (session.amountCents !== order.amount_cents || session.currency !== order.currency || (session.orderId && session.orderId !== order.id) || !session.paymentId) {
    await raiseAlert(tx, 'payment_mismatch', session.sessionId, order.id);
    return;
  }
  const [project] = await tx<{ deleted_at: Date | null }[]>`select deleted_at from projects where id = ${order.project_id} for update`;
  const [other] = await tx`
    select 1 from orders where project_id = ${order.project_id} and id <> ${order.id} and payment_state in ('paid', 'refund_requested') limit 1`;
  await tx`
    update orders set payment_state = 'paid', paid_at = now(), due_at = now() + make_interval(hours => ${order.offer.deliverHours}),
      payment_id = ${session.paymentId}, checkout_session_id = ${session.sessionId}, duplicate = ${Boolean(other)} where id = ${order.id}`;
  await track(ctx, tx, 'paid', { projectId: order.project_id });
  const [early] = await tx<{ refunded_cents: number }[]>`delete from early_refunds where payment_id = ${session.paymentId} returning refunded_cents`;
  if (early && early.refunded_cents >= order.amount_cents) return applyRefund(ctx, tx, session.paymentId, early.refunded_cents);
  // Neither of these can be fulfilled. Maintenance sends the money back within a minute.
  if (project?.deleted_at) return raiseAlert(tx, 'paid_after_deletion', order.id, order.id);
  if (other) return raiseAlert(tx, 'duplicate_payment', order.id, order.id);
  await queueNotice(tx, order, 'receipt');
  if (early) await applyRefund(ctx, tx, session.paymentId, early.refunded_cents);
  // Media must outlive the order while it is being made. The real date is set at delivery.
  await tx`update projects set expires_at = greatest(expires_at, now() + interval '60 days') where id = ${order.project_id}`;
  const [exp] = await tx<{ id: string }[]>`
    insert into exports (order_id, revision_id, edition) values (${order.id}, ${order.revision_id}, 1)
    on conflict (order_id, edition) do nothing returning id`;
  if (exp) await queueRender(tx, order, exp.id, 1);
}

/** Makes sure an open checkout can no longer be paid. If it already was, the payment is applied instead. */
export async function closeCheckout(ctx: Ctx, order: OrderRow): Promise<void> {
  if (order.checkout_session_id) return settleSession(ctx, order, true);
  // Nobody was ever given a link to this one.
  await ctx.sql`update orders set payment_state = 'expired' where id = ${order.id} and payment_state = 'pending' and checkout_session_id is null`;
}

/** Asks the processor directly, for callbacks that never arrived. */
export async function settleSession(ctx: Ctx, order: OrderRow, closeIfOpen = false): Promise<void> {
  if (!order.checkout_session_id) return;
  if (closeIfOpen) await ctx.payments.expire(order.checkout_session_id);
  const session = await ctx.payments.retrieve(order.checkout_session_id);
  await ctx.sql.begin((tx) => applySession(ctx, tx, session));
}

export async function handlePaymentWebhook(ctx: Ctx, raw: string, signature: string): Promise<void> {
  let event;
  try {
    event = ctx.payments.parseWebhook(raw, signature);
  } catch {
    throw new AppError(400, 'bad_signature', 'Signature check failed.');
  }
  await ctx.sql.begin(async (tx) => {
    await tx`insert into payment_events (provider_event_id, type) values (${event.id}, ${event.type}) on conflict do nothing`;
    const [row] = await tx<{ handled_at: Date | null }[]>`select handled_at from payment_events where provider_event_id = ${event.id} for update`;
    if (row!.handled_at) return;
    if (event.type === 'session') await applySession(ctx, tx, event.session);
    if (event.type === 'refund') await applyRefund(ctx, tx, event.paymentId, event.refundedCents);
    if (event.type === 'dispute') await applyDispute(tx, event.paymentId, event.state);
    await tx`update payment_events set handled_at = now() where provider_event_id = ${event.id}`;
  });
}

/* ---------- money going back ---------- */

/** A payment and its refund can be reported at the same moment. Whichever comes second must see the first. */
const lockPayment = (tx: Tx, paymentId: string) => tx`select pg_advisory_xact_lock(hashtext(${paymentId}))`;

/** Records how much of a payment has been returned. `refundedCents` is the processor's running total. */
export async function applyRefund(ctx: Ctx, tx: Tx, paymentId: string, refundedCents: number): Promise<void> {
  await lockPayment(tx, paymentId);
  const [order] = await tx<OrderRow[]>`select * from orders where payment_id = ${paymentId} for update`;
  if (!order) {
    await tx`
      insert into early_refunds (payment_id, refunded_cents) values (${paymentId}, ${refundedCents})
      on conflict (payment_id) do update set refunded_cents = greatest(early_refunds.refunded_cents, excluded.refunded_cents)`;
    return;
  }
  const total = Math.min(refundedCents, order.amount_cents);
  if (total <= order.refunded_cents) return;
  if (total < order.amount_cents) {
    await tx`update orders set refunded_cents = ${total} where id = ${order.id}`;
    const [sent] = await tx<{ n: number }[]>`select count(*)::int as n from notifications where order_id = ${order.id} and kind = 'partly_refunded'`;
    return queueNotice(tx, order, 'partly_refunded', sent!.n + 1);
  }
  await tx`update orders set payment_state = 'refunded', refunded_cents = ${total}, refunded_at = now() where id = ${order.id}`;
  await stopRender(tx, order.id, 'refunded');
  await tx`update alerts set resolved_at = now() where order_id = ${order.id} and resolved_at is null and kind not in ('dispute', 'customer_message')`;
  await track(ctx, tx, 'refunded', { projectId: order.project_id });
  await queueNotice(tx, order, 'refunded');
}

async function stopRender(tx: Tx, orderId: string, code: string) {
  await tx`
    update jobs set state = 'cancelled', lease_token = null, finished_at = now()
    where type = 'render_export' and state in ('queued', 'running') and payload->>'exportId' in (select id::text from exports where order_id = ${orderId})`;
  await tx`update exports set state = 'failed', error_code = ${code} where order_id = ${orderId} and state in ('queued', 'rendering', 'checking')`;
}

async function applyDispute(tx: Tx, paymentId: string, state: 'open' | 'won' | 'lost') {
  // An "opened" notice that arrives late must not reopen a decided dispute.
  const [order] = await tx<{ id: string }[]>`
    update orders set disputed_at = coalesce(disputed_at, now()), dispute_state = ${state},
      payment_state = case when ${state} = 'lost' and payment_state = 'refund_requested' then 'paid' else payment_state end
    where payment_id = ${paymentId} and (dispute_state is null or dispute_state = 'open') returning id`;
  if (state === 'open') return raiseAlert(tx, 'dispute', paymentId, order?.id ?? null);
  if (order && state === 'lost') await stopRender(tx, order.id, 'dispute_lost');
  await tx`update alerts set resolved_at = now() where dedupe_key = ${`dispute:${paymentId}`} and resolved_at is null`;
}

export type RefundReason = 'operator' | 'auto_late' | 'auto_duplicate' | 'auto_deleted';

/** Sends money back. The whole remaining amount unless `cents` says otherwise. */
export async function refundOrder(ctx: Ctx, order: OrderRow, reason: RefundReason, cents?: number): Promise<void> {
  if (!order.payment_id || !['paid', 'refund_requested'].includes(order.payment_state)) throw new AppError(409, 'not_paid', 'There is no payment to refund.');
  if (order.dispute_state === 'open' || order.dispute_state === 'lost')
    throw new AppError(409, 'disputed', 'The bank is deciding about this payment, so it cannot be refunded here. Answer the dispute at the payment processor.');
  const left = order.amount_cents - order.refunded_cents;
  if (cents !== undefined && cents > left) throw new AppError(400, 'refund_too_large', `Only $${(left / 100).toFixed(2)} of this payment is left to refund.`);
  if (cents !== undefined && cents < left) {
    const id = order.payment_id;
    const record = async () => {
      const { refundedCents } = await ctx.payments.payment(id);
      await ctx.sql.begin((tx) => applyRefund(ctx, tx, id, refundedCents));
      return refundedCents;
    };
    // An earlier refund may have gone through with only its reply lost. Never add to a total nobody has seen.
    if ((await record()) !== order.refunded_cents) throw refundMoved();
    await sendRefund(ctx, order, order.refunded_cents, cents);
    await record();
    return;
  }
  // Written down first, so a crash or an outage after this line is finished by maintenance.
  await ctx.sql`update orders set payment_state = 'refund_requested', refund_reason = ${reason}, refund_requested_at = now() where id = ${order.id} and payment_state = 'paid'`;
  await settleRefund(ctx, order).catch((e: unknown) => { if (!(e instanceof ProviderError)) throw e; });
}

export const refundMoved = () => new AppError(409, 'refund_changed', 'Part of this payment was returned since you opened this page. Check the new total first.');

/** The same request always has the same key, so sending it again cannot refund twice. */
async function sendRefund(ctx: Ctx, order: OrderRow, already: number, cents: number) {
  try {
    await ctx.payments.refund(order.payment_id!, `refund-${order.id}-${already}-${cents}-${order.refund_attempt}`, cents);
  } catch (e) {
    // The processor answers a repeated key with its first answer, even a refusal. A timeout is not an answer.
    if (e instanceof ProviderError && /^stripe_(?!409|429)[45]\d\d$/.test(e.code))
      await ctx.sql`update orders set refund_attempt = refund_attempt + 1 where id = ${order.id} and refund_attempt = ${order.refund_attempt}`;
    throw e;
  }
}

/** Looks at what the processor already returned before asking for more, so a repeat never refunds twice. */
export async function settleRefund(ctx: Ctx, order: OrderRow): Promise<void> {
  const id = order.payment_id!;
  const before = await ctx.payments.payment(id);
  const left = before.amountCents - before.refundedCents;
  if (left > 0) await sendRefund(ctx, order, before.refundedCents, left);
  const after = left > 0 ? await ctx.payments.payment(id) : before;
  await ctx.sql.begin((tx) => applyRefund(ctx, tx, id, after.refundedCents));
}

/* ---------- how busy we are ---------- */

const TYPICAL_RENDER_MS = 240_000;

/** Decides whether to take new money, from what is happening to the orders already paid for. */
export async function intake(ctx: Ctx): Promise<{ closed: null | 'overdue' | 'failing' | 'no_worker' | 'too_busy'; waitMinutes: number; filmMinutes: number }> {
  const [row] = await ctx.sql<{ waiting: number; typical: number | null; overdue: boolean; failed: number; silent: boolean }[]>`
    select
      (select count(*)::int from exports e join orders o on o.id = e.order_id where o.payment_state = 'paid' and e.state in ('queued', 'rendering', 'checking')) as waiting,
      (select avg(render_ms)::float from (select render_ms from exports where state = 'ready' and render_ms is not null order by completed_at desc limit 20) t) as typical,
      exists (select 1 from orders o where o.payment_state = 'paid' and not o.duplicate and o.dispute_state is null and o.due_at < now()
        and not exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')) as overdue,
      (select count(*)::int from exports e where e.state = 'failed' and e.error_code not in ('refunded', 'dispute_lost') and e.created_at > now() - interval '6 hours'
        and e.created_at > coalesce((select max(completed_at) from exports where state = 'ready'), 'epoch')) as failed,
      exists (select 1 from jobs where type = 'render_export' and state = 'queued' and run_after < now() - interval '30 minutes')
        and not exists (select 1 from jobs where type = 'render_export' and state = 'running' and lease_until > now())
        and not exists (select 1 from exports where completed_at > now() - interval '30 minutes') as silent`;
  const { waiting, typical, overdue, failed, silent } = row!;
  const filmMinutes = (typical ?? TYPICAL_RENDER_MS) / 60_000;
  const waitMinutes = Math.max(3, Math.ceil((waiting + 1) * filmMinutes));
  return {
    waitMinutes, filmMinutes,
    closed: overdue ? 'overdue' : failed >= 3 ? 'failing' : silent ? 'no_worker' : waitMinutes > ctx.config.MAX_WAIT_HOURS * 60 ? 'too_busy' : null,
  };
}

/* ---------- delivery ---------- */

const editions = (db: Db, orderId: string) => db<ExportRow[]>`
  select e.*, a.bytes from exports e left join assets a on a.id = e.asset_id where e.order_id = ${orderId} order by e.edition`;

type OwnedOrder = OrderRow & { deletes_at: Date; film_deleted: boolean };
/** Works after the film is deleted too, because the record of a purchase belongs to the buyer. */
async function ownedOrder(db: Db, user: User, id: string, lock = false): Promise<OwnedOrder> {
  const [row] = await db<OwnedOrder[]>`
    select o.*, p.expires_at as deletes_at, p.deleted_at is not null as film_deleted from orders o join projects p on p.id = o.project_id
    where o.id = ${id} and o.owner_id = ${user.id} ${lock ? db`for update of o` : db``}`;
  if (!row) throw new AppError(404, 'not_found', 'We could not find that order.');
  return row;
}

const stateOfOrder = (order: Pick<OrderRow, 'payment_state' | 'duplicate' | 'dispute_state'>, latest?: ExportRow['state']): OrderState =>
  order.payment_state === 'pending' ? 'awaiting_payment'
    : order.payment_state === 'expired' ? 'expired'
    : order.payment_state === 'refunded' || order.payment_state === 'refund_requested' || order.duplicate || order.dispute_state === 'lost' ? 'refunded'
    : (latest ?? 'queued');

export type OrderExtras = Pick<OrderView, 'ahead' | 'waitMinutes' | 'cases'>;
export function describeOrder(order: OwnedOrder, list: ExportRow[], extras: OrderExtras = { ahead: 0, waitMinutes: null, cases: [] }, now = new Date()): OrderView {
  const latest = list.at(-1);
  const best = order.film_deleted || order.dispute_state === 'lost' ? undefined : list.filter((e) => e.state === 'ready').at(-1);
  const later = list.filter((e) => e.edition > 1);
  const active = later.some((e) => ['queued', 'rendering', 'checking'].includes(e.state));
  const delivered = later.filter((e) => e.state === 'ready').length;
  const open = order.payment_state === 'paid' && Boolean(best) && order.correction_deadline !== null && order.correction_deadline > now;
  return {
    id: order.id, reference: order.reference, projectId: order.project_id, state: stateOfOrder(order, latest?.state), bytes: best?.bytes ?? null, edition: latest?.edition ?? 1,
    downloadable: Boolean(best) && order.payment_state === 'paid',
    correction: active ? 'in_progress' : delivered >= order.corrections_allowed ? 'used' : open ? 'available' : 'closed',
    correctionDeadline: order.correction_deadline?.toISOString() ?? null,
    deletesAt: best ? order.deletes_at.toISOString() : null,
    filmDeleted: order.film_deleted, offer: order.offer, amountCents: order.amount_cents, refundedCents: order.refunded_cents,
    createdAt: order.created_at.toISOString(), paidAt: order.paid_at?.toISOString() ?? null, dueAt: order.due_at?.toISOString() ?? null, ...extras,
  };
}

async function extras(ctx: Ctx, orderId: string, latest?: ExportRow): Promise<OrderExtras> {
  const cases = await ctx.sql<{ number: number; kind: OrderExtras['cases'][number]['kind']; state: 'open' | 'answered'; reply: string | null; created_at: Date }[]>`
    select number, kind, state, reply, created_at from support_cases where order_id = ${orderId} order by number desc limit 10`;
  const view = cases.map((c) => ({ number: c.number, kind: c.kind, state: c.state, reply: c.reply, createdAt: c.created_at.toISOString() }));
  if (!latest || !['queued', 'rendering', 'checking'].includes(latest.state)) return { ahead: 0, waitMinutes: null, cases: view };
  const [line] = await ctx.sql<{ ahead: number }[]>`
    select count(*)::int as ahead from jobs where type = 'render_export' and state in ('queued', 'running')
      and created_at < (select created_at from jobs where dedupe_key = ${`render:${latest.id}:${latest.round}`})`;
  const { filmMinutes } = await intake(ctx);
  return { ahead: line!.ahead, waitMinutes: Math.max(3, Math.ceil(filmMinutes * (line!.ahead + 1))), cases: view };
}

export async function orderView(ctx: Ctx, user: User, id: string): Promise<OrderView> {
  let order = await ownedOrder(ctx.sql, user, id);
  // The buyer usually returns before the callback lands. Asking once here saves them a wait.
  if (order.payment_state === 'pending' && order.checkout_session_id) {
    await settleSession(ctx, order).catch((e: unknown) => {
      if (!(e instanceof ProviderError)) throw e;
    });
    order = await ownedOrder(ctx.sql, user, id);
  }
  const list = await editions(ctx.sql, id);
  return describeOrder(order, list, await extras(ctx, id, list.at(-1)));
}

export async function listOrders(ctx: Ctx, user: User): Promise<AccountView['orders']> {
  const rows = await ctx.sql<(OwnedOrder & { latest: ExportRow['state'] | null })[]>`
    select o.*, p.expires_at as deletes_at, p.deleted_at is not null as film_deleted,
      (select e.state from exports e where e.order_id = o.id order by edition desc limit 1) as latest
    from orders o join projects p on p.id = o.project_id where o.owner_id = ${user.id} and o.payment_state not in ('pending', 'expired') order by o.created_at desc limit 200`;
  return rows.map((o) => ({
    id: o.id, reference: o.reference, state: stateOfOrder(o, o.latest ?? undefined), amountCents: o.amount_cents, refundedCents: o.refunded_cents,
    currency: o.currency, createdAt: (o.paid_at ?? o.created_at).toISOString(), filmDeleted: o.film_deleted,
  }));
}

export async function downloadUrl(ctx: Ctx, user: User, id: string): Promise<string> {
  const order = await ownedOrder(ctx.sql, user, id);
  if (order.film_deleted) throw new AppError(410, 'film_deleted', 'This film has been deleted. The record of your order is still here.');
  if (order.payment_state !== 'paid' || order.duplicate || order.dispute_state === 'lost') throw new AppError(403, 'not_entitled', 'This order cannot be downloaded.');
  const [file] = await ctx.sql<{ private_key: string }[]>`
    select a.private_key from exports e join assets a on a.id = e.asset_id where e.order_id = ${id} and e.state = 'ready' order by e.edition desc limit 1`;
  if (!file) throw new AppError(409, 'not_ready', 'Your film is not finished yet.');
  const url = await ctx.storage.signedUrl(file.private_key, 300, { download: `memoryfilm-${order.reference}.mp4` });
  await track(ctx, ctx.sql, 'downloaded', { projectId: order.project_id });
  return url;
}

export async function submitCorrection(ctx: Ctx, user: User, id: string, revisionId: string): Promise<void> {
  await ctx.sql.begin(async (tx) => {
    const order = await ownedOrder(tx, user, id, true);
    if (order.payment_state !== 'paid') throw new AppError(409, 'not_entitled', 'This order cannot be corrected.');
    if (!order.correction_deadline || order.correction_deadline < new Date())
      throw new AppError(409, 'correction_closed', 'The correction window for this film has closed. Contact us if something went wrong.');
    const list = await editions(tx, id);
    const later = list.filter((e) => e.edition > 1);
    if (later.some((e) => ['queued', 'rendering', 'checking'].includes(e.state)))
      throw new AppError(409, 'correction_running', 'Your correction is already being made.');
    if (later.filter((e) => e.state === 'ready').length >= order.corrections_allowed)
      throw new AppError(409, 'correction_used', 'The included correction has been used.');
    const p = await ownedProject(tx, user, order.project_id, true);
    const [rev] = await tx<{ content: Draft; state: string; manifest_digest: string; project_version: number }[]>`
      select content, state, manifest_digest, project_version from revisions where id = ${revisionId} and project_id = ${order.project_id}`;
    if (!rev || rev.state !== 'ready' || p.current_revision_id !== revisionId || rev.project_version !== p.version)
      throw new AppError(409, 'preview_stale', 'The film changed since this preview. Watch the updated preview first.');
    const delivered = list.filter((e) => e.state === 'ready').at(-1);
    const [before] = await tx<{ content: Draft; manifest_digest: string }[]>`
      select content, manifest_digest from revisions where id = ${delivered?.revision_id ?? order.revision_id}`;
    if (before!.manifest_digest === rev.manifest_digest) throw new AppError(409, 'no_changes', 'This is the same film you already have. Change something first.');
    const [first] = await tx<{ content: Draft }[]>`select content from revisions where id = ${order.revision_id}`;
    const original = new Set(first!.content.photos.map((x) => x.assetId));
    if (rev.content.photos.some((x) => !original.has(x.assetId))) throw new AppError(409, 'photos_locked', 'A correction can only use the original photos.');

    const failed = later.find((e) => e.state === 'failed');
    const [exp] = failed
      ? await tx<{ id: string; round: number }[]>`
          update exports set state = 'queued', revision_id = ${revisionId}, round = round + 1, error_code = null where id = ${failed.id} returning id, round`
      : await tx<{ id: string; round: number }[]>`
          insert into exports (order_id, revision_id, edition) values (${id}, ${revisionId}, ${(list.at(-1)?.edition ?? 1) + 1}) returning id, round`;
    await queueRender(tx, order, exp!.id, exp!.round);
    await track(ctx, tx, 'correction_used', { projectId: order.project_id });
  });
}
