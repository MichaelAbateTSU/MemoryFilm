import { connect } from '@memoryfilm/db';
import type { Db, Sql } from '@memoryfilm/db';
import type { FunnelEvent } from '@memoryfilm/contracts';
import { localWriter, openAiWriter } from '@memoryfilm/story';
import type { StoryWriter } from '@memoryfilm/story';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';
import { createMailer } from '../mailer.ts';
import type { Mailer } from '../mailer.ts';
import { createPayments } from '../payments.ts';
import type { Payments } from '../payments.ts';
import { createSpeech } from '../speech/index.ts';
import type { Speech } from '../speech/index.ts';
import { createStorage } from '../storage/index.ts';
import type { Storage } from '../storage/index.ts';
import { keyedHash } from '../tokens.ts';

export type Ctx = {
  config: Config;
  sql: Sql;
  storage: Storage;
  payments: Payments;
  mailer: Mailer;
  speech: Speech;
  story: StoryWriter;
};

export function createContext(config: Config, overrides: Partial<Ctx> = {}): Ctx {
  return {
    config,
    sql: overrides.sql ?? connect(config.DATABASE_URL),
    storage: overrides.storage ?? createStorage(config),
    payments: overrides.payments ?? createPayments(config),
    mailer: overrides.mailer ?? createMailer(config),
    speech: overrides.speech ?? createSpeech(config),
    story: overrides.story ?? (config.drivers.story === 'openai'
      ? openAiWriter({
          apiKey: config.OPENAI_API_KEY!, model: config.OPENAI_MODEL,
          inputUsdPerMTok: config.OPENAI_INPUT_USD_PER_MTOK, outputUsdPerMTok: config.OPENAI_OUTPUT_USD_PER_MTOK,
        })
      : localWriter()),
  };
}

/** Counts a request against a fixed window and refuses it once the limit is reached. */
export async function rateLimit(ctx: Ctx, key: string, limit: number, windowSeconds: number) {
  const hashed = keyedHash(ctx.config.APP_SECRET, 'rate', key);
  const [row] = await ctx.sql<{ hits: number; retry: number }[]>`
    insert into rate_limits (key, window_start)
    values (${hashed}, date_bin(make_interval(secs => ${windowSeconds}), now(), 'epoch'))
    on conflict (key, window_start) do update set hits = rate_limits.hits + 1
    returning hits, ceil(extract(epoch from window_start + make_interval(secs => ${windowSeconds}) - now()))::int as retry`;
  if (row!.hits > limit)
    throw new AppError(429, 'rate_limited', 'Too many tries. Please wait a little and try again.', { retryAfter: Math.max(1, row!.retry) });
}

/** Free work across all customers stops for the day once the ceiling is reached. Paid orders are never affected. */
export async function requireFreeBudget(ctx: Ctx, db: Db = ctx.sql, extraMicros = 0) {
  const [row] = await db<{ spent: number }[]>`
    select (select coalesce(sum(cost_micros), 0) from usage_events where not paid and created_at > date_trunc('day', now()))::bigint
      + (select coalesce(sum(reserved_micros), 0) from revisions where state = 'preparing')::bigint as spent`;
  if (row!.spent + extraMicros >= ctx.config.DAILY_FREE_SPEND_USD * 1_000_000 && ctx.config.DAILY_FREE_SPEND_USD > 0)
    throw new AppError(503, 'daily_limit', 'We have reached today’s limit for free previews. Your film is saved. Please come back tomorrow.');
}

const bucket = (n: number) => (n < 8 ? '<8' : n <= 12 ? '8-12' : n <= 18 ? '13-18' : '19-24');

/** Content-free funnel events. Never pass names, answers, file names or real ids. */
export async function track(ctx: Pick<Ctx, 'config'>, db: Db, name: FunnelEvent, o: { projectId?: string; photos?: number; error?: string } = {}) {
  const subject = o.projectId ? keyedHash(ctx.config.APP_SECRET, 'funnel', o.projectId).slice(0, 22) : null;
  await db`
    insert into funnel_events (name, subject, photo_bucket, template, error_category, seconds_since_start)
    values (${name}, ${subject}, ${o.photos === undefined ? null : bucket(o.photos)}, 'heirloom@1', ${o.error ?? null},
      (select extract(epoch from now() - created_at)::int from projects where id = ${o.projectId ?? null}))`;
}

export async function raiseAlert(db: Db, kind: string, subject: string, orderId: string | null = null) {
  await db`insert into alerts (dedupe_key, kind, order_id) values (${`${kind}:${subject}`}, ${kind}, ${orderId}) on conflict do nothing`;
}

const urls = new Map<string, { url: Promise<string>; until: number }>();
/** Reuses a signed URL for a while, so pictures do not reload on every status check. */
export function stableUrl(ctx: Ctx, key: string): Promise<string> {
  const now = Date.now();
  const hit = urls.get(key);
  if (hit && hit.until > now) return hit.url;
  if (urls.size > 5000) for (const [k, v] of urls) if (v.until <= now) urls.delete(k);
  const url = ctx.storage.signedUrl(key, 3600);
  urls.set(key, { url, until: now + 25 * 60_000 });
  url.catch(() => urls.delete(key));
  return url;
}
