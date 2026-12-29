import { enqueue } from '@memoryfilm/db';
import type { AccountView } from '@memoryfilm/contracts';
import type { Db, Tx } from '@memoryfilm/db';
import { AppError, ProviderError } from '../errors.ts';
import type { User } from './auth.ts';
import { removeSignIn } from './auth.ts';
import { raiseAlert, rateLimit, stableUrl } from './context.ts';
import type { Ctx } from './context.ts';
import { closeCheckout, intake, listOrders, queueNotice, refundOrder, settleRefund, settleSession } from './orders.ts';
import type { OrderRow } from './orders.ts';
import { dropStaleUploads, ownedProject, photoKey, projectPrefix } from './projects.ts';
import { reconcile } from './reconcile.ts';

const undelivered = (tx: Db, projectId: string) => tx<{ id: string }[]>`
  select o.id from orders o where o.project_id = ${projectId} and o.payment_state in ('paid', 'refund_requested') and not o.duplicate and o.dispute_state is distinct from 'lost'
    and (not exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')
      or exists (select 1 from exports e where e.order_id = o.id and e.state in ('queued', 'rendering', 'checking'))) limit 1`;

/** Ends access at once and hands the files to the purge job. Running renders lose their lease here. */
async function closeProject(tx: Tx, projectId: string) {
  await tx`update projects set deleted_at = now(), draft = null, version = version + 1 where id = ${projectId} and deleted_at is null`;
  await tx`
    update jobs set state = 'cancelled', lease_token = null, finished_at = now(), payload = '{}'
    where project_id = ${projectId} and type <> 'purge_project' and state in ('queued', 'running')`;
  await tx`update revisions set state = 'failed', reserved_chars = 0, reserved_micros = 0 where project_id = ${projectId} and state = 'preparing'`;
  // The second sweep catches anything a dying worker or an open upload link wrote after the first.
  await enqueue(tx, { type: 'purge_project', dedupeKey: `purge:${projectId}:1`, projectId, payload: { sweep: 1 }, priority: 80 });
  await enqueue(tx, { type: 'purge_project', dedupeKey: `purge:${projectId}:2`, projectId, payload: { sweep: 2 }, delaySeconds: 3 * 3600 });
}

export async function deleteProject(ctx: Ctx, user: User, projectId: string): Promise<void> {
  await ownedProject(ctx.sql, user, projectId);
  // Close open payment pages first. If one turns out to be paid, the check below stops the deletion.
  const open = await ctx.sql<OrderRow[]>`select * from orders where project_id = ${projectId} and payment_state = 'pending'`;
  for (const o of open) {
    try {
      await closeCheckout(ctx, o);
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      throw new AppError(503, 'checkout_unavailable', 'An open payment page could not be closed. Please try again in a minute.');
    }
  }
  await ctx.sql.begin(async (tx) => {
    await ownedProject(tx, user, projectId, true);
    if ((await undelivered(tx, projectId)).length)
      throw new AppError(409, 'order_in_progress', 'You have paid for a film that is still being made. Wait for it to finish, or ask us for a refund, and then delete it.');
    await tx`update orders set payment_state = 'expired' where project_id = ${projectId} and payment_state = 'pending'`;
    await closeProject(tx, projectId);
  });
}

/**
 * Deletions are also written down next to the files, outside the database. A database restored from
 * a backup can then be told what was deleted after the backup was made. Holds a random id and a date.
 */
const RECORDS = 'deletions/';
const RECORD_DAYS = 60;
const deletionRecord = (kind: 'film' | 'account', id: string, day = new Date()) => `${RECORDS}${day.toISOString().slice(0, 10)}/${kind}-${id}`;

/** Deletes again anything a restored database has brought back. Runs whenever a worker starts. */
export async function honorDeletions(ctx: Ctx): Promise<{ films: number; accounts: number }> {
  const done = { films: 0, accounts: 0 };
  const oldest = new Date(Date.now() - RECORD_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const key of await ctx.storage.list(RECORDS)) {
    const [, day, kind, id] = /^deletions\/([\d-]{10})\/(film|account)-([\da-f-]{36})$/.exec(key) ?? [];
    if (!day || !id) continue;
    if (day < oldest) {
      await ctx.storage.remove(key);
      continue;
    }
    await ctx.sql.begin(async (tx) => {
      if (kind === 'film' && (await tx`select 1 from projects where id = ${id} and (deleted_at is null or draft is not null) for update`).length) {
        await tx`delete from jobs where dedupe_key in (${`purge:${id}:1`}, ${`purge:${id}:2`})`;
        await closeProject(tx, id);
        done.films++;
      }
      if (kind === 'account' && (await tx`select 1 from users where id = ${id} and closed_at is null and last_sign_in_at < ${day}::date + 1`).length) {
        await eraseAccount(tx, id);
        done.accounts++;
      }
    });
  }
  return done;
}

/* ---------- accounts ---------- */

export async function accountView(ctx: Ctx, user: User): Promise<AccountView> {
  const [row] = await ctx.sql<{ created_at: Date }[]>`select created_at from users where id = ${user.id}`;
  return { email: user.email, since: row!.created_at.toISOString(), orders: await listOrders(ctx, user) };
}

/** Everything we hold about one person, with links to their files that work for an hour. Finished films stay on the order page, which checks payment. */
export async function exportAccount(ctx: Ctx, user: User) {
  await rateLimit(ctx, `export:${user.id}`, 10, 3600);
  const [account] = await ctx.sql`select email, created_at, adult_confirmed_at, terms_version, terms_accepted_at, last_sign_in_at from users where id = ${user.id}`;
  const films = await ctx.sql<{ id: string; draft: unknown; created_at: Date; expires_at: Date; permission_confirmed_at: Date | null }[]>`
    select id, draft, created_at, expires_at, permission_confirmed_at from projects where owner_id = ${user.id} and deleted_at is null order by created_at`;
  const files = await ctx.sql<{ project_id: string; kind: string; private_key: string; filename: string | null; taken_at: Date | null }[]>`
    select a.project_id, a.kind, a.private_key, a.filename, a.taken_at from assets a join projects p on p.id = a.project_id
    where p.owner_id = ${user.id} and p.deleted_at is null and a.state = 'ready' and a.kind <> 'export' order by a.created_at`;
  const messages = await ctx.sql`
    select o.reference, c.kind, c.message, c.reply, c.created_at from support_cases c join orders o on o.id = c.order_id where o.owner_id = ${user.id} order by c.created_at`;
  return {
    exportedAt: new Date().toISOString(), account, orders: await listOrders(ctx, user), messages,
    films: await Promise.all(films.map(async (f) => ({
      ...f,
      files: await Promise.all(files.filter((a) => a.project_id === f.id).map(async (a) => ({
        kind: a.kind, name: a.filename, takenAt: a.taken_at, link: absolute(ctx, await stableUrl(ctx, a.kind === 'photo' ? photoKey(a, 'original') : a.private_key)),
      }))),
    }))),
  };
}
const absolute = (ctx: Ctx, url: string) => new URL(url, ctx.config.APP_URL).href;

async function eraseAccount(tx: Tx, userId: string) {
  const [old] = await tx<{ email: string }[]>`select email from users where id = ${userId} for update`;
  if (!old) return;
  await tx`delete from login_codes where email = ${old.email}`;
  await tx`delete from sessions where user_id = ${userId}`;
  await tx`delete from operator_keys where user_id = ${userId}`;
  await tx`update support_cases set message = null, reply = null where order_id in (select id from orders where owner_id = ${userId})`;
  await tx`update users set email = ${`closed-${userId}@account.invalid`}, auth_id = null, closed_at = now() where id = ${userId}`;
}

/** Deletes every film, then the email address. Order records stay, tied to a number instead of a person. */
export async function closeAccount(ctx: Ctx, user: User, typedEmail: string): Promise<void> {
  if (typedEmail !== user.email) throw new AppError(400, 'wrong_email', 'That is not the email on this account.');
  const films = await ctx.sql<{ id: string }[]>`select id from projects where owner_id = ${user.id} and deleted_at is null`;
  // Every film is checked before any is deleted.
  for (const { id } of films)
    if ((await undelivered(ctx.sql, id)).length)
      throw new AppError(409, 'order_in_progress', 'A film you paid for is still being made. Wait for it to finish, or ask us for a refund, and then close your account.');
  for (const { id } of films) await deleteProject(ctx, user, id);
  const [row] = await ctx.sql<{ auth_id: string | null }[]>`select auth_id from users where id = ${user.id}`;
  await closeUser(ctx, user.id, row?.auth_id ?? null);
}

/** The deletion is written down last, so a step that fails leaves a working account and no record against it. */
async function closeUser(ctx: Ctx, id: string, authId: string | null) {
  if (authId) await removeSignIn(ctx, authId);
  await ctx.sql.begin(async (tx) => {
    await eraseAccount(tx, id);
    await ctx.storage.put(deletionRecord('account', id), Buffer.from('deleted'), 'text/plain');
  });
}

export async function purgeProject(ctx: Ctx, projectId: string, tx: Tx) {
  await ctx.storage.put(deletionRecord('film', projectId), Buffer.from('deleted'), 'text/plain');
  await ctx.storage.removePrefix(projectPrefix(projectId));
  await tx`update revisions set content = null, manifest = null where project_id = ${projectId}`;
  await tx`delete from narration_clips where project_id = ${projectId}`;
  await tx`update assets set filename = null, digest = null where project_id = ${projectId}`;
  await tx`update jobs set payload = '{}' where project_id = ${projectId} and type <> 'purge_project'`;
  await tx`update projects set purged_at = now(), draft = null where id = ${projectId}`;
}

/** Refunds what the terms promise to refund, up to a daily limit that stops a bug from emptying the account. */
async function returnMoney(ctx: Ctx): Promise<void> {
  for (const o of await ctx.sql<OrderRow[]>`select * from orders where payment_state = 'refund_requested' and (dispute_state is null or dispute_state = 'won') order by created_at limit 20`)
    await settleRefund(ctx, o).catch((e: unknown) => { if (!(e instanceof ProviderError)) throw e; });

  const owed = await ctx.sql<(OrderRow & { film_deleted: boolean })[]>`
    select o.*, p.deleted_at is not null as film_deleted from orders o join projects p on p.id = o.project_id
    where o.payment_state = 'paid' and (o.dispute_state is null or o.dispute_state = 'won') and (o.duplicate or (o.due_at < now() or p.deleted_at is not null)
      and not exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')) order by o.paid_at limit 50`;
  if (!owed.length) return;
  const [today] = await ctx.sql<{ n: number }[]>`
    select count(*)::int as n from orders where refund_reason like 'auto_%' and coalesce(refunded_at, now()) > now() - interval '1 day'`;
  const room = Math.max(0, ctx.config.AUTO_REFUND_DAILY_LIMIT - today!.n);
  for (const o of owed.slice(0, room)) await refundOrder(ctx, o, o.duplicate ? 'auto_duplicate' : o.film_deleted ? 'auto_deleted' : 'auto_late');
  if (owed.length > room) await raiseAlert(ctx.sql, 'refund_limit', new Date().toISOString().slice(0, 10));
}

let checkedAt = 0;
/** Slower housekeeping: compare our records with the processor's, and forget what we no longer need. */
async function hourlyChecks(ctx: Ctx): Promise<void> {
  if (Date.now() - checkedAt < 3600_000) return;
  checkedAt = Date.now();
  const findings = await reconcile(ctx, { since: new Date(Date.now() - 3 * 86_400_000) }).catch((e: unknown) => { if (e instanceof ProviderError) return null; throw e; });
  for (const f of findings ?? []) if (f.urgent) await raiseAlert(ctx.sql, `check_${f.kind}`, f.subject, f.orderId);
  await ctx.sql`delete from funnel_events where created_at < now() - interval '400 days'`;
  await ctx.sql`delete from usage_events where created_at < now() - interval '400 days'`;
  await ctx.sql`update support_cases set message = null, reply = null where answered_at < now() - interval '180 days' and (message is not null or reply is not null)`;
  const quiet = await ctx.sql<{ id: string; auth_id: string | null }[]>`
    select u.id, u.auth_id from users u where u.closed_at is null and u.last_sign_in_at < now() - interval '365 days'
      and not exists (select 1 from projects p where p.owner_id = u.id and p.deleted_at is null) limit 100`;
  for (const u of quiet) await closeUser(ctx, u.id, u.auth_id).catch((e: unknown) => { if (!(e instanceof ProviderError)) throw e; });
}

/** Everything that has to happen even when no customer is looking. Runs once a minute. */
export async function runMaintenance(ctx: Ctx): Promise<void> {
  await returnMoney(ctx);
  const pending = await ctx.sql<OrderRow[]>`
    select * from orders where payment_state = 'pending' and checkout_session_id is not null and created_at < now() - interval '5 minutes'
    order by created_at limit 20`;
  for (const o of pending) await settleSession(ctx, o).catch((e: unknown) => { if (!(e instanceof ProviderError)) throw e; });
  await ctx.sql`update orders set payment_state = 'expired' where payment_state = 'pending' and checkout_session_id is null and created_at < now() - interval '1 day'`;

  await dropStaleUploads(ctx);
  const expired = await ctx.sql<{ id: string }[]>`
    select id from projects where deleted_at is null and expires_at < now()
      or (deleted_at is null and last_active_at < now() - interval '24 hours'
          and exists (select 1 from assets a where a.project_id = projects.id and a.kind = 'photo')
          and not exists (select 1 from assets a where a.project_id = projects.id and a.kind = 'photo' and a.state in ('ready', 'uploaded')))
    limit 50`;
  for (const { id } of expired)
    await ctx.sql.begin(async (tx) => {
      const [locked] = await tx`select 1 from projects where id = ${id} and deleted_at is null for update`;
      const [open] = await tx`select 1 from orders where project_id = ${id} and payment_state = 'pending'`;
      if (locked && !open && (await undelivered(tx, id)).length === 0) await closeProject(tx, id);
    });

  await ctx.sql.begin(async (tx) => {
    const soon = await tx<{ project_id: string; id: string }[]>`
      update projects p set reminded_at = now() from orders o
      where o.project_id = p.id and o.payment_state = 'paid' and not o.duplicate and p.deleted_at is null and p.reminded_at is null
        and p.expires_at < now() + interval '3 days' and exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready')
      returning p.id as project_id, o.id`;
    for (const o of soon) await queueNotice(tx, o, 'expiring');
    const stalled = await tx<{ id: string }[]>`
      select o.id from orders o where o.payment_state = 'paid' and not o.duplicate and exists (
        select 1 from exports e where e.order_id = o.id and e.state in ('queued', 'rendering', 'checking')
          and coalesce((select j.created_at from jobs j where j.dedupe_key = 'render:' || e.id || ':' || e.round), e.created_at) < now() - interval '10 minutes')`;
    for (const o of stalled) await raiseAlert(tx, 'order_stalled', o.id, o.id);
  });

  const { closed } = await intake(ctx);
  if (closed) await raiseAlert(ctx.sql, 'checkout_closed', `${closed}:${new Date().toISOString().slice(0, 10)}`);
  else await ctx.sql`update alerts set resolved_at = now() where kind = 'checkout_closed' and resolved_at is null`;
  await hourlyChecks(ctx);

  await ctx.sql`delete from login_codes where created_at < now() - interval '1 day'`;
  await ctx.sql`delete from sessions where expires_at < now()`;
  await ctx.sql`delete from rate_limits where window_start < now() - interval '2 days'`;

  const alerts = await ctx.sql<{ dedupe_key: string; kind: string; reference: string | null }[]>`
    select a.dedupe_key, a.kind, o.reference from alerts a left join orders o on o.id = a.order_id where a.notified_at is null and a.resolved_at is null limit 20`;
  for (const a of alerts) {
    console.error(JSON.stringify({ level: 'alert', kind: a.kind, order: a.reference }));
    try {
      for (const to of ctx.config.OPERATOR_EMAILS)
        await ctx.mailer.send({
          to, key: `alert:${a.dedupe_key}:${to}`, subject: `MemoryFilm alert: ${a.kind}${a.reference ? ` (${a.reference})` : ''}`,
          text: `Something needs a person: ${a.kind}.\n\nOrder: ${a.reference ?? 'unknown'}\n\n${ctx.config.APP_URL}/operator`,
        });
      await ctx.sql`update alerts set notified_at = now() where dedupe_key = ${a.dedupe_key}`;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
    }
  }
}
