import { randomUUID } from 'node:crypto';
import { json } from './client.ts';
import type { Db, Sql, Tx } from './client.ts';

export const LEASE_SECONDS = 120;
export const MAX_ATTEMPTS = 3;
const BACKOFF_SECONDS = [30, 120];

export type JobPayloads = {
  normalize_photo: { assetId: string };
  prepare_preview: { revisionId: string };
  name_sample: { text: string; voice: 'june' | 'theo' };
  render_export: { exportId: string; round: number };
  send_email: { notificationId: string };
  purge_project: { sweep: number };
};
export type JobType = keyof JobPayloads;
export type Job<T extends JobType = JobType> = {
  [K in T]: { id: string; type: K; projectId: string | null; payload: JobPayloads[K]; attempts: number; leaseToken: string };
}[T];

export async function enqueue<T extends JobType>(
  sql: Db,
  job: { type: T; dedupeKey: string; payload: JobPayloads[T]; projectId?: string; priority?: number; delaySeconds?: number },
): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into jobs (type, dedupe_key, project_id, payload, priority, run_after)
    values (${job.type}, ${job.dedupeKey}, ${job.projectId ?? null}, ${json(sql, job.payload)}, ${job.priority ?? 0},
            now() + make_interval(secs => ${job.delaySeconds ?? 0}))
    on conflict (dedupe_key) do update set dedupe_key = excluded.dedupe_key
    returning id`;
  return row!.id;
}

/** Takes one ready job, or one whose worker stopped renewing its lease. */
export async function claim(sql: Sql, types: JobType[]): Promise<Job | null> {
  const [row] = await sql<Job[]>`
    update jobs set state = 'running', attempts = attempts + 1, lease_token = ${randomUUID()},
      lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
    where id = (
      select id from jobs
      where type in ${sql(types)} and attempts < ${MAX_ATTEMPTS}
        and ((state = 'queued' and run_after <= now()) or (state = 'running' and lease_until < now()))
      order by priority desc, run_after
      for update skip locked limit 1)
    returning id, type, project_id as "projectId", payload, attempts, lease_token as "leaseToken"`;
  return row ?? null;
}

export async function heartbeat(sql: Db, job: Job): Promise<boolean> {
  const rows = await sql`
    update jobs set lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
    where id = ${job.id} and lease_token = ${job.leaseToken} and state = 'running' returning id`;
  return rows.length === 1;
}

export class LeaseLost extends Error {
  constructor() {
    super('lease_lost');
    this.name = 'LeaseLost';
  }
}

/** Commits a result and finishes the job together. Only the current lease holder can do this. */
export async function finish(sql: Sql, job: Job, commit: (tx: Tx) => Promise<void> = async () => undefined): Promise<void> {
  await sql.begin(async (tx) => {
    const held = await tx`
      select 1 from jobs where id = ${job.id} and lease_token = ${job.leaseToken} and state = 'running' for update`;
    if (held.length === 0) throw new LeaseLost();
    await commit(tx);
    await tx`update jobs set state = 'done', finished_at = now(), lease_until = null, last_error_code = null where id = ${job.id}`;
  });
}

/** Returns true when the job will not run again. `onDead` runs in the same transaction. */
export async function fail(
  sql: Sql, job: Job, code: string, retryable: boolean, onDead: (tx: Tx) => Promise<void>,
): Promise<boolean> {
  const dead = !retryable || job.attempts >= MAX_ATTEMPTS;
  return sql.begin(async (tx) => {
    const rows = await tx`
      update jobs set last_error_code = ${code}, lease_until = null, lease_token = null,
        state = ${dead ? 'failed' : 'queued'}, finished_at = ${dead ? tx`now()` : null},
        run_after = now() + make_interval(secs => ${BACKOFF_SECONDS[job.attempts - 1] ?? 120})
      where id = ${job.id} and lease_token = ${job.leaseToken} and state = 'running' returning id`;
    if (rows.length === 0) return false;
    if (dead) await onDead(tx);
    return dead;
  });
}

/** Jobs whose last allowed attempt died without reporting back. */
export async function sweepDead(sql: Sql, onDead: (tx: Tx, job: Job, code: string) => Promise<void>): Promise<number> {
  return sql.begin(async (tx) => {
    const rows = await tx<Job[]>`
      update jobs set state = 'failed', finished_at = now(), last_error_code = 'worker_lost'
      where id in (select id from jobs where state = 'running' and lease_until < now() and attempts >= ${MAX_ATTEMPTS}
                   for update skip locked)
      returning id, type, project_id as "projectId", payload, attempts, lease_token as "leaseToken"`;
    for (const job of rows) await onDead(tx, job, 'worker_lost');
    return rows.length;
  });
}

/** Hands a job back untouched, for a worker that is shutting down. */
export async function release(sql: Sql, job: Job): Promise<void> {
  await sql`
    update jobs set state = 'queued', attempts = greatest(0, attempts - 1), lease_token = null, lease_until = null, run_after = now()
    where id = ${job.id} and lease_token = ${job.leaseToken} and state = 'running'`;
}
