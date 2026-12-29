import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { LIMITS } from '@memoryfilm/contracts';
import type { OperatorAction } from '@memoryfilm/contracts';
import type { Db } from '@memoryfilm/db';
import { AppError } from '../errors.ts';
import { safeEqual, sha256 } from '../tokens.ts';
import type { User } from './auth.ts';
import { rateLimit } from './context.ts';
import type { Ctx } from './context.ts';
import { answerCase } from './support.ts';
import { queueRender, refundMoved, refundOrder } from './orders.ts';
import type { ExportRow, OrderRow } from './orders.ts';

/* ---------- second step ---------- */

const STEP_SECONDS = 30;
export const OPERATOR_MINUTES = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const base32 = (bytes: Buffer) => {
  const bits = Array.from(bytes, (b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? []).map((b) => ALPHABET[parseInt(b.padEnd(5, '0'), 2)]).join('');
};

/** RFC 6238 with SHA-1 and six digits, which is what every authenticator app expects. */
export function totp(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const at = mac.at(-1)! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const boxKey = (ctx: Ctx) => Buffer.from(hkdfSync('sha256', ctx.config.APP_SECRET, '', 'operator-key', 32));
function seal(ctx: Ctx, secret: Buffer): string {
  const iv = randomBytes(12);
  const box = createCipheriv('aes-256-gcm', boxKey(ctx), iv);
  const body = Buffer.concat([box.update(secret), box.final()]);
  return Buffer.concat([iv, box.getAuthTag(), body]).toString('base64');
}
function unseal(ctx: Ctx, sealed: string): Buffer {
  const raw = Buffer.from(sealed, 'base64');
  const box = createDecipheriv('aes-256-gcm', boxKey(ctx), raw.subarray(0, 12));
  box.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([box.update(raw.subarray(28)), box.final()]);
}

/** Run from the server's command line only, so a stolen mailbox is not enough to become an operator. */
export async function enrollOperator(ctx: Ctx, email: string): Promise<{ key: string; uri: string }> {
  if (!ctx.config.OPERATOR_EMAILS.includes(email)) throw new Error(`${email} is not in OPERATOR_EMAILS`);
  const secret = randomBytes(20);
  await ctx.sql.begin(async (tx) => {
    const [user] = await tx<{ id: string }[]>`insert into users (email) values (${email}) on conflict (email) do update set email = excluded.email returning id`;
    await tx`
      insert into operator_keys (user_id, sealed_secret) values (${user!.id}, ${seal(ctx, secret)})
      on conflict (user_id) do update set sealed_secret = excluded.sealed_secret, last_step = 0, created_at = now()`;
    await tx`update sessions set operator_until = null where user_id = ${user!.id}`;
    await log(tx, user!.id, 'enrolled');
  });
  const key = base32(secret);
  return { key, uri: `otpauth://totp/MemoryFilm:${encodeURIComponent(email)}?secret=${key}&issuer=MemoryFilm` };
}

export async function operatorHasKey(ctx: Ctx, user: User): Promise<boolean> {
  return (await ctx.sql`select 1 from operator_keys where user_id = ${user.id}`).length === 1;
}

export async function confirmOperator(ctx: Ctx, user: User, token: string, code: string, now = Date.now()): Promise<void> {
  if (!user.operator) throw new AppError(404, 'not_found', 'We could not find that.');
  await rateLimit(ctx, `operator-code:${user.id}`, 8, 900);
  const step = Math.floor(now / 1000 / STEP_SECONDS);
  await ctx.sql.begin(async (tx) => {
    const [row] = await tx<{ sealed_secret: string; last_step: number }[]>`select sealed_secret, last_step from operator_keys where user_id = ${user.id} for update`;
    const secret = row && unseal(ctx, row.sealed_secret);
    // One step either side allows for a slow clock. A code that was already used is refused.
    const match = secret && [step, step - 1, step + 1].find((s) => s > row.last_step && safeEqual(totp(secret, s), code));
    if (!match) throw new AppError(400, 'bad_code', 'That code did not work. Wait for the next one and try again.');
    await tx`update operator_keys set last_step = ${match} where user_id = ${user.id}`;
    await tx`update sessions set operator_until = now() + make_interval(mins => ${OPERATOR_MINUTES}) where token_hash = ${sha256(token)} and user_id = ${user.id}`;
    await log(tx, user.id, 'signed_in');
  });
}

const log = (db: Db, operatorId: string | null, action: string, orderId: string | null = null, detail: string | null = null) =>
  db`insert into operator_log (operator_id, action, order_id, detail) values (${operatorId}, ${action}, ${orderId}, ${detail})`;

/* ---------- orders ---------- */

export type OperatorOrder = {
  id: string; reference: string; payment_state: OrderRow['payment_state']; duplicate: boolean; dispute_state: string | null; paid_at: Date | null; due_at: Date | null;
  created_at: Date; amount_cents: number; refunded_cents: number; edition: number | null; export_state: ExportRow['state'] | null; error_code: string | null; attempts: number | null;
  last_error_code: string | null; render_ms: number | null; completed_at: Date | null; corrections_allowed: number; email_state: string | null; film_deleted: boolean;
};
export type OperatorCase = { order_id: string; reference: string; number: number; kind: string; message: string | null; created_at: Date };

/** Order facts only. Photos, names and story text are deliberately absent. Messages people send us are shown. */
export async function operatorOverview(ctx: Ctx, find?: string) {
  const wanted = find?.trim().toUpperCase();
  const orders = await ctx.sql<OperatorOrder[]>`
    select o.id, o.reference, o.payment_state, o.duplicate, o.dispute_state, o.paid_at, o.due_at, o.created_at, o.corrections_allowed, o.amount_cents, o.refunded_cents,
      e.edition, e.state as export_state, e.error_code, e.render_ms, e.completed_at, j.attempts, j.last_error_code, n.state as email_state, p.deleted_at is not null as film_deleted
    from orders o join projects p on p.id = o.project_id
    left join lateral (select * from exports where order_id = o.id order by edition desc limit 1) e on true
    left join jobs j on j.dedupe_key = 'render:' || e.id || ':' || e.round
    left join lateral (select state from notifications where order_id = o.id order by created_at desc limit 1) n on true
    where ${wanted ? ctx.sql`o.reference = ${wanted}` : ctx.sql`o.payment_state <> 'expired'`} order by o.created_at desc limit 100`;
  const cases = await ctx.sql<OperatorCase[]>`
    select c.order_id, o.reference, c.number, c.kind, c.message, c.created_at from support_cases c join orders o on o.id = c.order_id
    where c.state = 'open' order by c.created_at limit 50`;
  const alerts = await ctx.sql<{ dedupe_key: string; kind: string; reference: string | null; created_at: Date }[]>`
    select a.dedupe_key, a.kind, o.reference, a.created_at from alerts a left join orders o on o.id = a.order_id
    where a.resolved_at is null order by a.created_at desc limit 50`;
  const [money] = await ctx.sql<{ spent_today: number; previews: number; paid: number; spent_30: number; sales_30: number; refunds_30: number }[]>`
    select
      (select coalesce(sum(cost_micros), 0)::bigint from usage_events where not paid and created_at > date_trunc('day', now())) as spent_today,
      (select coalesce(sum(cost_micros), 0)::bigint from usage_events where not paid and created_at > now() - interval '30 days') as spent_30,
      (select count(distinct subject)::int from funnel_events where name = 'preview_ready' and created_at > now() - interval '30 days') as previews,
      (select count(*)::int from orders where paid_at > now() - interval '30 days' and not duplicate) as paid,
      (select coalesce(sum(amount_cents), 0)::bigint from orders where paid_at > now() - interval '30 days') as sales_30,
      (select coalesce(sum(refunded_cents), 0)::bigint from orders where paid_at > now() - interval '30 days') as refunds_30`;
  const funnel = await ctx.sql<{ name: string; n: number }[]>`
    select name, count(distinct coalesce(subject, id::text))::int as n from funnel_events where created_at > now() - interval '30 days' group by name`;
  const history = await ctx.sql<{ id: number; action: string; reference: string | null; detail: string | null; created_at: Date; email: string | null }[]>`
    select l.id, l.action, l.detail, l.created_at, o.reference, u.email from operator_log l left join orders o on o.id = l.order_id left join users u on u.id = l.operator_id
    order by l.id desc limit 30`;
  return { orders, cases, alerts, history, money: money!, funnel: Object.fromEntries(funnel.map((f) => [f.name, f.n])) };
}

export async function operatorAct(ctx: Ctx, operator: Pick<User, 'id'>, orderId: string, act: OperatorAction): Promise<void> {
  const [order] = await ctx.sql<OrderRow[]>`select * from orders where id = ${orderId}`;
  if (!order) throw new AppError(404, 'not_found', 'No such order.');
  switch (act.action) {
    case 'resolve_alerts':
      await ctx.sql`update alerts set resolved_at = now() where order_id = ${orderId} and resolved_at is null`;
      break;
    case 'answer':
      await answerCase(ctx, orderId, act.number, act.reply);
      break;
    case 'refund':
      if (act.seen !== order.refunded_cents) throw refundMoved();
      await refundOrder(ctx, order, 'operator', act.cents);
      break;
    case 'grant_correction':
      if (order.payment_state !== 'paid') throw new AppError(409, 'not_paid', 'This order is not paid.');
      await ctx.sql`
        update orders set corrections_allowed = (select count(*) from exports where order_id = ${orderId} and edition > 1 and state = 'ready') + 1,
          correction_deadline = now() + make_interval(hours => ${LIMITS.correctionHours})
        where id = ${orderId} and exists (select 1 from exports where order_id = ${orderId} and state = 'ready')`;
      break;
    case 'retry':
      if (order.payment_state !== 'paid') throw new AppError(409, 'not_paid', 'This order is not paid.');
      await ctx.sql.begin(async (tx) => {
        const [exp] = await tx<{ id: string; round: number }[]>`
          update exports set state = 'queued', round = round + 1, error_code = null
          where id = (select id from exports where order_id = ${orderId} order by edition desc limit 1) and state = 'failed' returning id, round`;
        if (!exp) throw new AppError(409, 'not_failed', 'Only a failed render can be retried.');
        await queueRender(tx, order, exp.id, exp.round);
      });
  }
  await log(ctx.sql, operator.id, act.action, orderId, act.action === 'refund' ? `${act.cents ?? order.amount_cents - order.refunded_cents} cents` : act.action === 'answer' ? `case ${act.number}` : null);
}
