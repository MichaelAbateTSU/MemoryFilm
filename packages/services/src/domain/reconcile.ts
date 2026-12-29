import type { SessionStatus } from '../payments.ts';
import type { Ctx } from './context.ts';
import { applySession } from './orders.ts';

export type Finding = {
  kind: string;
  subject: string;
  orderId: string | null;
  reference: string | null;
  ageMinutes: number;
  impact: string;
  next: string;
  /** Needs a person now. The rest is still inside the time we promised. */
  urgent: boolean;
};

/** Each row is an order that breaks a promise. An empty result is the healthy state. */
const CHECKS: { kind: string; urgent: boolean; impact: string; next: string; where: string }[] = [
  { kind: 'paid_without_payment_id', urgent: true, impact: 'Marked paid with nothing to refund against', next: 'Find the payment at the processor by order number', where: `o.payment_state in ('paid', 'refund_requested', 'refunded') and o.payment_id is null` },
  { kind: 'amount_differs_from_offer', urgent: true, impact: 'Charged something other than the price shown', next: 'Compare with the processor and refund the difference', where: `o.amount_cents <> (o.offer->>'priceCents')::int` },
  { kind: 'paid_without_film', urgent: true, impact: 'Paid, but no film was ever queued', next: 'Retry from the operator page or refund', where: `o.payment_state = 'paid' and not o.duplicate and not exists (select 1 from exports e where e.order_id = o.id)` },
  { kind: 'film_without_job', urgent: true, impact: 'Waiting for work that nobody will do', next: 'Retry from the operator page', where: `o.payment_state = 'paid' and exists (select 1 from exports e where e.order_id = o.id and e.state in ('queued', 'rendering', 'checking')
      and not exists (select 1 from jobs j where j.dedupe_key = 'render:' || e.id || ':' || e.round and j.state in ('queued', 'running')))` },
  { kind: 'overdue', urgent: true, impact: 'Past the delivery time in the terms', next: 'Refunded automatically within a minute, up to the daily limit', where: `o.payment_state = 'paid' and not o.duplicate and o.due_at < now() and not exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')` },
  { kind: 'waiting', urgent: false, impact: 'Paid and still inside the promised time', next: 'Nothing yet', where: `o.payment_state = 'paid' and not o.duplicate and o.due_at >= now() and not exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')` },
  { kind: 'ready_without_file', urgent: true, impact: 'Told the film is ready, but there is no file', next: 'Retry the render', where: `o.payment_state = 'paid' and exists (select 1 from exports e left join assets a on a.id = e.asset_id where e.order_id = o.id and e.state = 'ready' and (a.id is null or a.bytes = 0))` },
  { kind: 'charged_twice', urgent: true, impact: 'Two live payments for one film', next: 'Refunded automatically within a minute', where: `o.payment_state = 'paid' and exists (select 1 from orders x where x.project_id = o.project_id and x.id <> o.id and x.payment_state = 'paid' and (x.paid_at, x.id) < (o.paid_at, o.id))` },
  { kind: 'refund_not_finished', urgent: true, impact: 'Refund asked for over ten minutes ago', next: 'Check the payment at the processor', where: `o.payment_state = 'refund_requested' and o.refund_requested_at < now() - interval '10 minutes'` },
  { kind: 'refund_total_wrong', urgent: true, impact: 'Marked refunded without the full amount going back', next: 'Compare with the processor', where: `o.payment_state = 'refunded' and o.refunded_cents <> o.amount_cents` },
  { kind: 'too_many_editions', urgent: true, impact: 'More finished films than were bought', next: 'Check the correction history', where: `(select count(*) from exports e where e.order_id = o.id and e.edition > 1 and e.state = 'ready') > o.corrections_allowed` },
  { kind: 'notice_not_sent', urgent: false, impact: 'An email about this order did not go out', next: 'The order page still shows everything. Check the mail service', where: `exists (select 1 from notifications n where n.order_id = o.id and (n.state = 'failed' or n.state = 'queued' and n.created_at < now() - interval '1 hour'))` },
];

/**
 * Compares orders with jobs, files and the payment processor. Reads only, unless `repair` is set,
 * which applies payments we missed. That is the same step a payment callback would have taken.
 */
export async function reconcile(ctx: Ctx, options: { since?: Date; repair?: boolean; files?: boolean } = {}): Promise<Finding[]> {
  const findings: Finding[] = [];
  const add = (f: Omit<Finding, 'ageMinutes'>, at: Date | null) => findings.push({ ...f, ageMinutes: at ? Math.round((Date.now() - at.getTime()) / 60_000) : 0 });
  for (const { where, ...c } of CHECKS)
    for (const o of await ctx.sql<{ id: string; reference: string; paid_at: Date | null }[]>`select o.id, o.reference, o.paid_at from orders o where ${ctx.sql.unsafe(where)} order by o.paid_at limit 200`)
      add({ ...c, subject: o.id, orderId: o.id, reference: o.reference }, o.paid_at);

  const since = options.since ?? new Date(Date.now() - 30 * 86_400_000);
  const missed: SessionStatus[] = [];
  for (const s of await ctx.payments.paidSince(since)) {
    const [o] = await ctx.sql<{ id: string; reference: string; payment_state: string; amount_cents: number; refunded_cents: number; payment_id: string | null; paid_at: Date | null }[]>`
      select id, reference, payment_state, amount_cents, refunded_cents, payment_id, paid_at from orders where checkout_session_id = ${s.sessionId} or id::text = ${s.orderId ?? ''}`;
    if (!o) add({ kind: 'payment_without_order', subject: s.sessionId, orderId: null, reference: null, urgent: true, impact: 'Someone paid and we have no order', next: 'Refund it at the processor' }, null);
    else if (o.payment_state === 'pending' || o.payment_state === 'expired') {
      missed.push(s);
      add({ kind: 'payment_not_applied', subject: o.id, orderId: o.id, reference: o.reference, urgent: true, impact: 'Paid at the processor, still unpaid here', next: 'Run again with --repair, or wait a minute for maintenance' }, null);
    } else if (s.paymentId) {
      const { amountCents, refundedCents } = await ctx.payments.payment(s.paymentId);
      if (amountCents !== o.amount_cents) add({ kind: 'amount_differs_from_processor', subject: o.id, orderId: o.id, reference: o.reference, urgent: true, impact: 'The two records disagree on the price', next: 'Compare with the processor' }, o.paid_at);
      if (refundedCents !== o.refunded_cents) add({ kind: 'refund_differs_from_processor', subject: o.id, orderId: o.id, reference: o.reference, urgent: true, impact: 'The two records disagree on what was refunded', next: 'Replay the refund event' }, o.paid_at);
    }
  }
  for (const e of await ctx.sql<{ payment_id: string; created_at: Date }[]>`select payment_id, created_at from early_refunds where created_at < now() - interval '1 hour'`)
    add({ kind: 'refund_without_order', subject: e.payment_id, orderId: null, reference: null, urgent: true, impact: 'A refund for a payment we never saw', next: 'Find the payment at the processor' }, e.created_at);

  if (options.files)
    for (const f of await ctx.sql<{ id: string; reference: string; private_key: string; bytes: number; paid_at: Date }[]>`
      select o.id, o.reference, a.private_key, a.bytes, o.paid_at from orders o join projects p on p.id = o.project_id join exports e on e.order_id = o.id and e.state = 'ready'
      join assets a on a.id = e.asset_id where o.payment_state = 'paid' and p.deleted_at is null`)
      if ((await ctx.storage.size(f.private_key)) !== f.bytes)
        add({ kind: 'file_missing', subject: f.id, orderId: f.id, reference: f.reference, urgent: true, impact: 'The finished film is not in storage', next: 'Retry the render' }, f.paid_at);

  if (options.repair) for (const s of missed) await ctx.sql.begin((tx) => applySession(ctx, tx, s));
  return findings.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.ageMinutes - a.ageMinutes);
}
