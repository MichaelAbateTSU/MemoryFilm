import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Draft, Manifest, Offer } from '@memoryfilm/contracts';
import { finish } from '@memoryfilm/db';
import type { Job, Tx } from '@memoryfilm/db';
import { canonicalJson, compileTimeline, TimelineError } from '@memoryfilm/film';
import type { CompileInput } from '@memoryfilm/film';
import {
  encodeWav, findPauses, hasPaidOrder, narrationCacheKey, narrationLines, photoKey, projectPrefix, purgeProject, queueNotice, raiseAlert, settleReservation, sha256, track, trimSilence,
} from '@memoryfilm/services';
import type { AssetRow, Ctx } from '@memoryfilm/services';
import { DERIVATIVES } from '../media/photo.ts';
import type { PhotoResult } from '../media/photo.ts';
import { run } from '../media/process.ts';
import { renderFilm } from '../media/render.ts';
import { BadExport, verifyExport } from '../media/verify.ts';
import { sendNotice } from './notices.ts';

export const SCRATCH_PREFIX = 'memoryfilm-job-';
type Work<T extends Job['type']> = Extract<Job, { type: T }>;

/** The work was cancelled or its data is gone. Nothing is wrong and nothing should be retried. */
export class Obsolete extends Error {}

async function scratch<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), SCRATCH_PREFIX));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Taken inside every final write, so a deleted project can never gain new files. */
async function requireAlive(tx: Tx, projectId: string) {
  const [row] = await tx`select 1 from projects where id = ${projectId} and deleted_at is null for update`;
  if (!row) throw new Obsolete();
}

const decoder = fileURLToPath(new URL('../media/photo-child.ts', import.meta.url));

async function normalizePhoto(ctx: Ctx, job: Work<'normalize_photo'>, signal: AbortSignal) {
  const { assetId } = job.payload;
  const [asset] = await ctx.sql<AssetRow[]>`select * from assets where id = ${assetId} and state = 'uploaded'`;
  if (!asset) return finish(ctx.sql, job);
  await scratch(async (dir) => {
    const input = path.join(dir, 'original');
    const out = path.join(dir, 'out');
    await mkdir(out);
    await ctx.storage.download(photoKey(asset, 'original'), input);
    // The decoder gets no environment, so a compromised image library would find no keys.
    const { stdout } = await run(process.execPath, ['--max-old-space-size=1024', '--import', import.meta.resolve('tsx'), decoder, input, out], {
      timeoutMs: 60_000, signal, env: { PATH: process.env.PATH, NODE_ENV: 'production' },
    });
    const reply = JSON.parse(stdout) as { ok: PhotoResult } | { rejected: string };
    if ('rejected' in reply) {
      await finish(ctx.sql, job, async (tx) => {
        await tx`update assets set state = 'rejected', reject_code = ${reply.rejected} where id = ${assetId}`;
      });
      await ctx.storage.removePrefix(asset.private_key);
      return;
    }
    for (const name of DERIVATIVES) await ctx.storage.put(photoKey(asset, name), { file: path.join(out, `${name}.jpg`) }, 'image/jpeg');
    const { digest, width, height, warnings, takenAt } = reply.ok;
    await finish(ctx.sql, job, async (tx) => {
      await requireAlive(tx, asset.project_id);
      await tx`
        update assets set state = 'ready', digest = ${digest}, width = ${width}, height = ${height}, warnings = ${tx.json(warnings)}, taken_at = ${takenAt} where id = ${assetId}`;
    });
  });
}

type ClipRow = { cache_key: string; asset_id: string; digest: string; duration_samples: number; sample_rate: number; pauses: { at: number; length: number }[] };

/** Speaks one line unless this project already has a recording of exactly these words in this voice. */
async function clipFor(ctx: Ctx, projectId: string, text: string, voice: Draft['settings']['voice'], revisionId?: string): Promise<ClipRow> {
  const cacheKey = narrationCacheKey(ctx.speech, text, voice);
  const find = async () => (await ctx.sql<ClipRow[]>`
    select c.*, a.digest from narration_clips c join assets a on a.id = c.asset_id where c.project_id = ${projectId} and c.cache_key = ${cacheKey}`)[0];
  const cached = await find();
  if (cached) return cached;
  const pcm = trimSilence(await ctx.speech.synthesize(text, voice));
  const wav = encodeWav(pcm);
  const id = randomUUID();
  const key = `${projectPrefix(projectId)}narration/${id}.wav`;
  await ctx.storage.put(key, wav, 'audio/wav');
  try {
    await ctx.sql.begin(async (tx) => {
      await requireAlive(tx, projectId);
      const paid = await hasPaidOrder(tx, projectId);
      await tx`
        insert into assets (id, project_id, kind, state, private_key, digest, bytes, duration_ms)
        values (${id}, ${projectId}, 'narration', 'ready', ${key}, ${sha256(wav)}, ${wav.length}, ${Math.round((pcm.samples.length / pcm.sampleRate) * 1000)})`;
      await tx`
        insert into narration_clips (project_id, cache_key, asset_id, duration_samples, sample_rate, pauses)
        values (${projectId}, ${cacheKey}, ${id}, ${pcm.samples.length}, ${pcm.sampleRate}, ${tx.json(findPauses(pcm))})`;
      await tx`
        insert into usage_events (project_id, kind, units, cost_micros, paid)
        values (${projectId}, 'speech', ${text.length}, ${ctx.speech.costMicros(text)}, ${paid})`;
      // The recording now counts as real usage, so it leaves the preview's reservation.
      if (revisionId)
        await tx`
          update revisions set reserved_chars = greatest(0, reserved_chars - ${text.length}), reserved_micros = greatest(0, reserved_micros - ${ctx.speech.costMicros(text)})
          where id = ${revisionId}`;
    });
  } catch (e) {
    await ctx.storage.remove(key);
    const raced = (e as { code?: string }).code === '23505' ? await find() : undefined;
    if (raced) return raced;
    throw e;
  }
  return (await find())!;
}

async function preparePreview(ctx: Ctx, job: Work<'prepare_preview'>) {
  const [rev] = await ctx.sql<{ id: string; project_id: string; content: Draft | null }[]>`
    select id, project_id, content from revisions where id = ${job.payload.revisionId} and state = 'preparing'`;
  if (!rev?.content) return finish(ctx.sql, job);
  const draft = rev.content;
  const photoRows = await ctx.sql<AssetRow[]>`select * from assets where project_id = ${rev.project_id} and kind = 'photo' and state = 'ready'`;
  const photos: CompileInput['photos'] = Object.fromEntries(
    photoRows.map((a) => [a.id, { digest: a.digest!, width: a.width!, height: a.height! }]),
  );
  const clips: CompileInput['clips'] = {};
  const superseded = async () => !(await ctx.sql`select 1 from projects where id = ${rev.project_id} and current_revision_id = ${rev.id}`).length;
  for (const line of narrationLines(ctx.speech, draft)) {
    // A newer edit has replaced this preview, so there is no reason to pay for its narration.
    if (await superseded())
      return finish(ctx.sql, job, async (tx) => {
        await settleReservation(tx, rev.id);
        await tx`update revisions set state = 'failed', problem = 'A newer preview replaced this one.' where id = ${rev.id}`;
      });
    const c = await clipFor(ctx, rev.project_id, line.text, draft.settings.voice, rev.id);
    clips[line.key] = { assetId: c.asset_id, digest: c.digest, durationSamples: c.duration_samples, sampleRate: c.sample_rate, pauses: c.pauses };
  }
  let manifest: Manifest;
  try {
    ({ manifest } = compileTimeline({
      draft, photos, clips, speech: { engine: ctx.speech.engine, voice: ctx.speech.voiceId(draft.settings.voice), demo: ctx.speech.demo },
    }));
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    return finish(ctx.sql, job, async (tx) => {
      await settleReservation(tx, rev.id);
      await tx`update revisions set state = 'failed', problem = ${e.message} where id = ${rev.id}`;
    });
  }
  await finish(ctx.sql, job, async (tx) => {
    await requireAlive(tx, rev.project_id);
    await settleReservation(tx, rev.id);
    await tx`
      update revisions set state = 'ready', problem = null, manifest = ${tx.json(manifest as never)}, manifest_digest = ${sha256(canonicalJson(manifest))}
      where id = ${rev.id}`;
    await track(ctx, tx, 'preview_ready', { projectId: rev.project_id, photos: draft.photos.length });
  });
}

async function renderExport(ctx: Ctx, job: Work<'render_export'>, signal: AbortSignal) {
  const { exportId, round } = job.payload;
  const [row] = await ctx.sql<{ edition: number; order_id: string; project_id: string; manifest: Manifest | null; manifest_digest: string; offer: Offer }[]>`
    select e.edition, e.order_id, o.project_id, o.offer, r.manifest, r.manifest_digest
    from exports e join orders o on o.id = e.order_id join revisions r on r.id = e.revision_id
    where e.id = ${exportId} and e.round = ${round} and e.state <> 'ready' and o.payment_state = 'paid'`;
  if (!row?.manifest) return finish(ctx.sql, job);
  const { manifest } = row;
  const step = (state: 'rendering' | 'checking') => ctx.sql`
    update exports set state = ${state} where id = ${exportId} and round = ${round}
      and exists (select 1 from jobs where id = ${job.id} and lease_token = ${job.leaseToken})`;
  const prefix = `${projectPrefix(row.project_id)}exports/${exportId}/`;
  const started = Date.now();

  await scratch(async (dir) => {
    const file = path.join(dir, 'film.mp4');
    let key: string | null = null;
    // An earlier attempt may have uploaded a good file and died before saying so.
    for (const candidate of (await ctx.storage.list(prefix)).filter((k) => path.basename(k).startsWith(row.manifest_digest))) {
      await ctx.storage.download(candidate, file);
      if (await verifyExport(file, manifest).then(() => true, () => false)) {
        key = candidate;
        break;
      }
    }
    if (!key) {
      await step('rendering');
      const media = path.join(dir, 'media');
      const assets = new Map((await ctx.sql<AssetRow[]>`select * from assets where project_id = ${row.project_id}`).map((a) => [a.id, a]));
      const shots = new Map(manifest.scenes.flatMap((s) => s.photos).map((p) => [p.assetId, p.digest]));
      const need = (id: string, digest: string) => {
        const a = assets.get(id);
        if (!a || a.digest !== digest) throw new BadExport('missing_media');
        return a;
      };
      for (const [id, digest] of shots) {
        const a = need(id, digest);
        await mkdir(path.join(media, 'photos', id), { recursive: true });
        for (const name of ['display', 'backdrop'] as const) await ctx.storage.download(photoKey(a, name), path.join(media, 'photos', id, `${name}.jpg`));
      }
      await mkdir(path.join(media, 'narration'), { recursive: true });
      for (const cue of manifest.narration) await ctx.storage.download(need(cue.assetId, cue.digest).private_key, path.join(media, 'narration', `${cue.assetId}.wav`));
      await renderFilm({ manifest, mediaDir: media, output: file, scratch: dir, browser: ctx.config.REMOTION_BROWSER_EXECUTABLE, signal });
      await step('checking');
      await verifyExport(file, manifest);
      signal.throwIfAborted();
      key = `${prefix}${row.manifest_digest}-${job.leaseToken}.mp4`;
      await ctx.storage.put(key, { file }, 'video/mp4');
    }
    const finalKey = key;
    const { size } = await stat(file);
    try {
      await finish(ctx.sql, job, async (tx) => {
        await requireAlive(tx, row.project_id);
        const [asset] = await tx<{ id: string }[]>`
          insert into assets (project_id, kind, state, private_key, bytes, width, height, duration_ms)
          values (${row.project_id}, 'export', 'ready', ${finalKey}, ${size}, ${manifest.width}, ${manifest.height}, ${Math.round((manifest.durationInFrames / manifest.fps) * 1000)}) returning id`;
        const done = await tx`
          update exports set state = 'ready', asset_id = ${asset!.id}, completed_at = now(), render_ms = ${Date.now() - started}, error_code = null
          where id = ${exportId} and round = ${round} and state <> 'ready' returning id`;
        if (done.length === 0) throw new Obsolete();
        if (row.edition === 1)
          await tx`update orders set correction_deadline = now() + make_interval(hours => ${row.offer.correctionHours}) where id = ${row.order_id}`;
        await tx`update projects set expires_at = now() + make_interval(days => ${row.offer.keepDays}), reminded_at = null where id = ${row.project_id}`;
        await tx`update alerts set resolved_at = now() where order_id = ${row.order_id} and kind in ('order_stalled', 'render_failed') and resolved_at is null`;
        await queueNotice(tx, { id: row.order_id }, row.edition === 1 ? 'delivered' : 'corrected', row.edition);
        await track(ctx, tx, 'delivered', { projectId: row.project_id });
      });
    } catch (e) {
      const [alive] = await ctx.sql`select 1 from projects where id = ${row.project_id} and deleted_at is null`;
      if (!alive) await ctx.storage.remove(finalKey);
      throw e;
    }
  });
}

export async function handle(ctx: Ctx, job: Job, signal: AbortSignal): Promise<void> {
  switch (job.type) {
    case 'normalize_photo':
      return normalizePhoto(ctx, job, signal);
    case 'prepare_preview':
      return preparePreview(ctx, job);
    case 'name_sample':
      await clipFor(ctx, job.projectId!, job.payload.text, job.payload.voice);
      return finish(ctx.sql, job);
    case 'render_export':
      return renderExport(ctx, job, signal);
    case 'send_email':
      return sendNotice(ctx, job);
    case 'purge_project':
      return finish(ctx.sql, job, (tx) => purgeProject(ctx, job.projectId!, tx));
  }
}

/** Tells the customer and the operator when a job has run out of tries. */
export async function onDead(ctx: Ctx, tx: Tx, job: Job, code: string): Promise<void> {
  switch (job.type) {
    case 'normalize_photo':
      await tx`update assets set state = 'rejected', reject_code = 'processing_failed' where id = ${job.payload.assetId} and state = 'uploaded'`;
      return;
    case 'prepare_preview':
      await settleReservation(tx, job.payload.revisionId);
      await tx`
        update revisions set state = 'failed', problem = ${code.startsWith('speech') ? 'The voice service is not responding. Your words are saved. Try again in a few minutes.' : 'We could not build this preview. Your work is saved. Please try again.'}
        where id = ${job.payload.revisionId} and state = 'preparing'`;
      await raiseAlert(tx, 'preview_failed', job.payload.revisionId);
      return;
    case 'render_export': {
      const [exp] = await tx<{ order_id: string; edition: number; round: number }[]>`
        update exports set state = 'failed', error_code = ${code} where id = ${job.payload.exportId} and round = ${job.payload.round} and state <> 'ready' returning order_id, edition, round`;
      if (!exp) return;
      await raiseAlert(tx, 'render_failed', `${job.payload.exportId}:${exp.round}`, exp.order_id);
      await queueNotice(tx, { id: exp.order_id }, exp.edition === 1 ? 'failed' : 'correction_failed', exp.edition);
      return;
    }
    case 'send_email': {
      const [n] = await tx<{ order_id: string }[]>`update notifications set state = 'failed' where id = ${job.payload.notificationId} and state = 'queued' returning order_id`;
      if (n) await raiseAlert(tx, 'email_failed', job.payload.notificationId, n.order_id);
      return;
    }
    case 'purge_project':
      await raiseAlert(tx, 'purge_failed', job.projectId!);
      return;
    case 'name_sample':
  }
}
