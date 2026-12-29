import { setTimeout as sleep } from 'node:timers/promises';
import { LeaseLost, claim, fail, heartbeat, release, sweepDead } from '@memoryfilm/db';
import type { Job, JobType } from '@memoryfilm/db';
import { ProviderError } from '@memoryfilm/services';
import type { Ctx } from '@memoryfilm/services';
import { Obsolete, handle, onDead } from './jobs/handlers.ts';
import { BadExport } from './media/verify.ts';

export const LIGHT: JobType[] = ['normalize_photo', 'prepare_preview', 'name_sample', 'send_email', 'purge_project'];
export const HEAVY: JobType[] = ['render_export'];
const HEARTBEAT_MS = 30_000;

/** Codes and stack frames only. Messages can carry paths, text or URLs that belong to a family. */
export function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }));
}

/** System and Postgres codes, such as ECONNREFUSED or 23505, are safe to log. Messages are not. */
export const describe = (e: unknown) => ({ error: e instanceof Error ? e.name : typeof e, code: (e as { code?: string } | null)?.code });

function classify(e: unknown): { code: string; retryable: boolean } {
  if (e instanceof ProviderError) return { code: e.code, retryable: e.retryable };
  if (e instanceof BadExport) return { code: `export_${e.code}`, retryable: e.code !== 'missing_media' };
  if ((e as NodeJS.ErrnoException)?.code === 'ENOSPC') return { code: 'disk_full', retryable: true };
  return { code: 'internal', retryable: true };
}

export async function runJob(ctx: Ctx, job: Job, shutdown?: AbortSignal): Promise<void> {
  const lost = new AbortController();
  const signal = shutdown ? AbortSignal.any([lost.signal, shutdown]) : lost.signal;
  const timer = setInterval(() => {
    heartbeat(ctx.sql, job).then((held) => { if (!held) lost.abort(); }, () => undefined);
  }, HEARTBEAT_MS);
  const started = Date.now();
  try {
    await handle(ctx, job, signal);
    log('job_done', { type: job.type, job: job.id, ms: Date.now() - started });
  } catch (e) {
    if (shutdown?.aborted) return await release(ctx.sql, job);
    if (e instanceof LeaseLost || e instanceof Obsolete || lost.signal.aborted) {
      log('job_dropped', { type: job.type, job: job.id });
      if (e instanceof Obsolete) await ctx.sql`update jobs set state = 'cancelled', finished_at = now() where id = ${job.id} and lease_token = ${job.leaseToken}`;
      return;
    }
    const { code, retryable } = classify(e);
    const dead = await fail(ctx.sql, job, code, retryable, (tx) => onDead(ctx, tx, job, code));
    const frames = code === 'internal' && e instanceof Error ? e.stack?.split('\n').filter((l) => l.trim().startsWith('at ')).slice(0, 4) : undefined;
    log('job_failed', { type: job.type, job: job.id, code, attempt: job.attempts, dead, error: e instanceof Error ? e.name : typeof e, frames,
      ...(process.env.NODE_ENV === 'production' ? {} : { message: e instanceof Error ? e.message.slice(0, 600) : undefined }) });
  } finally {
    clearInterval(timer);
  }
}

/** Runs everything that is ready right now, then returns. Used by tests and one-off scripts. */
export async function drain(ctx: Ctx, types: JobType[] = [...LIGHT, ...HEAVY]): Promise<number> {
  let n = 0;
  for (let job = await claim(ctx.sql, types); job; job = await claim(ctx.sql, types)) {
    await runJob(ctx, job);
    n++;
  }
  return n;
}

export async function lane(ctx: Ctx, types: JobType[], shutdown: AbortSignal, beat: () => void): Promise<void> {
  while (!shutdown.aborted) {
    beat();
    try {
      const job = await claim(ctx.sql, types);
      if (job) await runJob(ctx, job, shutdown);
      else await sleep(700, undefined, { signal: shutdown }).catch(() => undefined);
    } catch (e) {
      log('lane_error', describe(e));
      await sleep(3000, undefined, { signal: shutdown }).catch(() => undefined);
    }
  }
}

export const sweep = (ctx: Ctx) => sweepDead(ctx.sql, (tx, job, code) => onDead(ctx, tx, job, code));
