import { randomUUID } from 'node:crypto';
import { ACCEPTED_TYPES, BEATS, BEAT_SOURCE, DraftSchema, LIMITS, draftProblems, emptyDraft, spokenText } from '@memoryfilm/contracts';
import type { AssetView, Beat, Draft, Manifest, Paragraph, PreviewView, ProjectView, RevisionView } from '@memoryfilm/contracts';
import { enqueue, json } from '@memoryfilm/db';
import type { Db, Tx } from '@memoryfilm/db';
import { canonicalJson, estimateSeconds } from '@memoryfilm/film';
import type { ClipKey } from '@memoryfilm/film';
import { StoryUnavailable, joinSentences, ownWords, storyInput } from '@memoryfilm/story';
import { AppError } from '../errors.ts';
import type { SignedUpload } from '../storage/index.ts';
import type { Speech } from '../speech/index.ts';
import { sha256 } from '../tokens.ts';
import type { User } from './auth.ts';
import { rateLimit, requireFreeBudget, stableUrl, track } from './context.ts';
import type { Ctx } from './context.ts';

export type ProjectRow = {
  id: string; owner_id: string; draft: Draft; version: number; current_revision_id: string | null; story_attempts: number;
  narration_chars: number; expires_at: Date; created_at: Date;
};
export type AssetRow = {
  id: string; project_id: string; kind: string; state: AssetView['state']; private_key: string; filename: string | null; digest: string | null;
  width: number | null; height: number | null; bytes: number; reject_code: string | null; warnings: string[]; content_type: string | null; taken_at: Date | null;
};

export const projectPrefix = (id: string) => `projects/${id}/`;
export const photoKey = (asset: { private_key: string }, name: 'original' | 'display' | 'preview' | 'thumb' | 'backdrop') =>
  `${asset.private_key}/${name}${name === 'original' ? '' : '.jpg'}`;

const notFound = () => new AppError(404, 'not_found', 'We could not find that film.');
const conflict = () => new AppError(409, 'version_conflict', 'This film was changed in another tab. We loaded the newest version.');

/** Every customer read and write goes through here, so ownership is checked in one place. */
export async function ownedProject(db: Db, user: User, id: string, lock = false): Promise<ProjectRow> {
  const [row] = await db<ProjectRow[]>`
    select * from projects where id = ${id} and owner_id = ${user.id} and deleted_at is null ${lock ? db`for update` : db``}`;
  if (!row) throw notFound();
  return { ...row, draft: DraftSchema.parse(row.draft) };
}

/** Unpaid films live for 7 quiet days and never more than 30. Paid films keep the date set at delivery. */
const nextExpiry = (db: Db) => db`
  case when exists (select 1 from orders o where o.project_id = projects.id and o.payment_state in ('paid', 'refund_requested')) then expires_at
       else least(created_at + interval '30 days', now() + interval '7 days') end`;

export async function writeDraft(tx: Tx, project: ProjectRow, draft: Draft, expected = project.version): Promise<number> {
  const [row] = await tx<{ version: number }[]>`
    update projects set draft = ${json(tx, draft)}, version = version + 1, last_active_at = now(), expires_at = ${nextExpiry(tx)}
    where id = ${project.id} and version = ${expected} and deleted_at is null returning version`;
  if (!row) throw conflict();
  return row.version;
}

export async function hasPaidOrder(db: Db, projectId: string): Promise<boolean> {
  const [row] = await db`select 1 from orders where project_id = ${projectId} and payment_state in ('paid', 'refund_requested') limit 1`;
  return Boolean(row);
}

export async function createProject(
  ctx: Ctx, user: User, { habit = '', ...input }: Pick<Draft, 'recipientName' | 'spokenName' | 'creatorName' | 'pov'> & { habit?: string },
): Promise<{ id: string; version: number }> {
  await rateLimit(ctx, `project:${user.id}`, 10, 86400);
  return ctx.sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${user.id}))`;
    const [active] = await tx<{ n: number }[]>`
      select count(*)::int as n from projects p where owner_id = ${user.id} and deleted_at is null
        and not exists (select 1 from orders o where o.project_id = p.id and o.payment_state in ('paid', 'refund_requested', 'refunded'))`;
    if (active!.n >= LIMITS.activeUnpaidProjects)
      throw new AppError(409, 'too_many_projects', `You already have ${active!.n} unfinished films. Finish or delete one to start another.`);
    const [row] = await tx<{ id: string; version: number }[]>`
      insert into projects (owner_id, draft, expires_at, permission_confirmed_at)
      values (${user.id}, ${json(tx, { ...emptyDraft(), ...input, answers: { ...emptyDraft().answers, habit } })}, now() + interval '7 days', now()) returning id, version`;
    await track(ctx, tx, 'project_started', { projectId: row!.id });
    return row!;
  });
}

export async function listProjects(ctx: Ctx, user: User) {
  const rows = await ctx.sql<{ id: string; name: string; expires_at: Date; cover: string | null; order_id: string | null; delivered: boolean }[]>`
    select p.id, p.draft->>'recipientName' as name, p.expires_at,
      (select a.private_key from assets a where a.project_id = p.id and a.kind = 'photo' and a.state = 'ready'
        order by (a.id::text = p.draft->>'coverAssetId') desc nulls last, (a.id::text = p.draft->'photos'->0->>'assetId') desc nulls last limit 1) as cover,
      o.id as order_id, exists (select 1 from exports e where e.order_id = o.id and e.state = 'ready') as delivered
    from projects p
    left join lateral (select id from orders where project_id = p.id and payment_state in ('paid', 'refund_requested', 'refunded') order by paid_at desc limit 1) o on true
    where p.owner_id = ${user.id} and p.deleted_at is null order by p.last_active_at desc`;
  return Promise.all(rows.map(async (r) => ({
    id: r.id, name: r.name, expiresAt: r.expires_at.toISOString(), orderId: r.order_id, delivered: r.delivered,
    coverUrl: r.cover ? await stableUrl(ctx, photoKey({ private_key: r.cover }, 'preview')) : null,
  })));
}

const REJECTED: Record<string, string> = {
  unsupported: 'This is not a JPEG, PNG, WebP or HEIC photo. Choose another file.',
  corrupt: 'We could not open this photo. Try exporting it again or choose another.',
  too_many_pixels: 'This photo is over 50 megapixels. Save a smaller copy and try again.',
  too_small: 'This picture is too small to show. Choose another.',
  too_large: 'This photo is over 20 MB. Save a smaller copy and try again.',
  processing_failed: 'Something went wrong while preparing this photo. Remove it and try again.',
};

export async function projectView(ctx: Ctx, user: User, id: string): Promise<ProjectView> {
  const p = await ownedProject(ctx.sql, user, id);
  const assets = await ctx.sql<AssetRow[]>`select * from assets where project_id = ${id} and kind = 'photo' order by created_at, id`;
  const [rev] = await ctx.sql<{ id: string; revision_number: number; state: RevisionView['state']; problem: string | null; project_version: number; manifest_digest: string | null }[]>`
    select id, revision_number, state, problem, project_version, manifest_digest from revisions where id = ${p.current_revision_id}`;
  const [order] = await ctx.sql<{ id: string; correction_deadline: Date | null; open: boolean }[]>`
    select o.id, o.correction_deadline, (o.payment_state = 'paid' and o.correction_deadline > now()
      and (select count(*) from exports e where e.order_id = o.id and e.edition > 1 and e.state <> 'failed') < o.corrections_allowed) as open
    from orders o where o.project_id = ${id} and o.payment_state in ('paid', 'refund_requested', 'refunded') and not o.duplicate
    order by o.paid_at desc limit 1`;
  const firstByDigest = new Map<string, string>();
  return {
    id, version: p.version, draft: p.draft, storyAttemptsLeft: Math.max(0, LIMITS.storyAttempts - p.story_attempts),
    expiresAt: p.expires_at.toISOString(), orderId: order?.id ?? null,
    correction: order?.open ? { orderId: order.id, deadline: order.correction_deadline!.toISOString() } : null,
    revision: rev
      ? { id: rev.id, number: rev.revision_number, state: rev.state, problem: rev.problem, version: rev.project_version, manifestDigest: rev.manifest_digest }
      : null,
    assets: await Promise.all(assets.map(async (a): Promise<AssetView> => {
      const duplicateOf = a.digest ? (firstByDigest.get(a.digest) ?? null) : null;
      if (a.digest && !duplicateOf) firstByDigest.set(a.digest, a.id);
      return {
        id: a.id, filename: a.filename ?? '', state: a.state, problem: a.reject_code ? (REJECTED[a.reject_code] ?? REJECTED.processing_failed!) : null,
        warnings: a.warnings, width: a.width, height: a.height, duplicateOf, takenAt: a.taken_at?.toISOString() ?? null,
        thumbUrl: a.state === 'ready' ? await stableUrl(ctx, photoKey(a, 'thumb')) : null,
      };
    })),
  };
}

export async function saveDraft(ctx: Ctx, user: User, id: string, version: number, draft: Draft): Promise<{ version: number }> {
  return ctx.sql.begin(async (tx) => {
    const p = await ownedProject(tx, user, id, true);
    if (p.version !== version) throw conflict();
    const known = new Set((await tx<{ id: string }[]>`select id from assets where project_id = ${id} and kind = 'photo'`).map((a) => a.id));
    if (draft.photos.some((x) => !known.has(x.assetId))) throw new AppError(400, 'unknown_photo', 'One of these photos is no longer part of the film.');
    const inFilm = new Set(draft.photos.map((x) => x.assetId));
    return {
      version: await writeDraft(tx, p, {
        ...draft,
        coverAssetId: draft.coverAssetId && inFilm.has(draft.coverAssetId) ? draft.coverAssetId : null,
        endingAssetId: draft.endingAssetId && inFilm.has(draft.endingAssetId) ? draft.endingAssetId : null,
      }),
    };
  });
}

/* ---------- photos ---------- */

/** No upload means the file had already arrived and only the confirmation was lost. */
export type UploadTicket = { assetId: string; upload: SignedUpload | null };

export async function requestUploads(
  ctx: Ctx, user: User, id: string, version: number, files: { name: string; size: number; type: string }[],
): Promise<{ tickets: UploadTicket[]; version: number; draft: Draft }> {
  await rateLimit(ctx, `upload:${user.id}`, 60, 3600);
  for (const f of files) {
    if (f.size > LIMITS.maxFileBytes) throw new AppError(413, 'too_large', `“${f.name}” is over 20 MB. Save a smaller copy and try again.`);
    const looksRight = (ACCEPTED_TYPES as readonly string[]).includes(f.type) || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name);
    if (!looksRight) throw new AppError(415, 'unsupported', `“${f.name}” is not a JPEG, PNG, WebP or HEIC photo.`);
  }
  await ownedProject(ctx.sql, user, id);
  // Links are signed before anything is saved, so a storage outage leaves no half-added photos behind.
  const assets = await Promise.all(files.map(async (f) => {
    const asset = { ...f, id: randomUUID(), type: f.type || 'application/octet-stream' };
    return { ...asset, upload: await ctx.storage.signedUpload(`${projectPrefix(id)}photos/${asset.id}/original`, { bytes: f.size, contentType: asset.type }) };
  }));
  const saved = await ctx.sql.begin(async (tx) => {
    const p = await ownedProject(tx, user, id, true);
    if (p.version !== version) throw conflict();
    if (await hasPaidOrder(tx, id)) throw new AppError(409, 'photos_locked', 'A correction uses the original photos. New ones cannot be added.');
    const used = await storedPhotos(tx, id);
    if (p.draft.photos.length + files.length > LIMITS.maxPhotos)
      throw new AppError(409, 'too_many_photos', `A film holds up to ${LIMITS.maxPhotos} photos. You can add ${LIMITS.maxPhotos - p.draft.photos.length} more.`);
    if (used.count + files.length > LIMITS.storedPhotos)
      throw new AppError(409, 'too_many_photos', 'Too many photos have been added and set aside. Remove some, then try again.');
    if (used.bytes + files.reduce((n, f) => n + f.size, 0) > LIMITS.maxTotalBytes)
      throw new AppError(413, 'too_large', 'These photos add up to more than 300 MB. Choose fewer or smaller files.');
    for (const a of assets)
      await tx`
        insert into assets (id, project_id, kind, state, private_key, filename, content_type, bytes)
        values (${a.id}, ${id}, 'photo', 'awaiting_upload', ${`${projectPrefix(id)}photos/${a.id}`}, ${a.name}, ${a.type}, ${a.size})`;
    const draft = DraftSchema.parse({ ...p.draft, photos: [...p.draft.photos, ...assets.map((a) => ({ assetId: a.id }))] });
    return { draft, version: await writeDraft(tx, p, draft) };
  });
  return { ...saved, tickets: assets.map((a) => ({ assetId: a.id, upload: a.upload })) };
}

async function storedPhotos(db: Db, id: string): Promise<{ count: number; bytes: number }> {
  const [row] = await db<{ count: number; bytes: number }[]>`
    select count(*)::int as count, coalesce(sum(bytes), 0)::bigint as bytes from assets where project_id = ${id} and kind = 'photo' and state <> 'rejected'`;
  return row!;
}

async function ownedPhoto(ctx: Ctx, user: User, id: string, assetId: string): Promise<AssetRow> {
  await ownedProject(ctx.sql, user, id);
  const [asset] = await ctx.sql<AssetRow[]>`select * from assets where id = ${assetId} and project_id = ${id} and kind = 'photo'`;
  if (!asset) throw new AppError(404, 'not_found', 'We could not find that photo.');
  return asset;
}

export async function retryUpload(ctx: Ctx, user: User, id: string, assetId: string): Promise<UploadTicket> {
  const asset = await ownedPhoto(ctx, user, id, assetId);
  if (asset.state !== 'awaiting_upload') return { assetId, upload: null };
  if ((await ctx.storage.size(photoKey(asset, 'original'))) !== null) {
    await completeUpload(ctx, user, id, assetId);
    return { assetId, upload: null };
  }
  return { assetId, upload: await ctx.storage.signedUpload(photoKey(asset, 'original'), { bytes: asset.bytes, contentType: asset.content_type! }) };
}

export async function completeUpload(ctx: Ctx, user: User, id: string, assetId: string): Promise<void> {
  const asset = await ownedPhoto(ctx, user, id, assetId);
  if (asset.state !== 'awaiting_upload') return;
  const size = await ctx.storage.size(photoKey(asset, 'original'));
  if (size === null) throw new AppError(409, 'not_uploaded', 'This photo has not finished uploading.');
  // Hosted storage does not enforce the declared size, so the real one is checked here.
  const others = (await storedPhotos(ctx.sql, id)).bytes - asset.bytes;
  const tooLarge = size > LIMITS.maxFileBytes || others + size > LIMITS.maxTotalBytes;
  if (tooLarge) await ctx.storage.removePrefix(asset.private_key);
  await ctx.sql.begin(async (tx) => {
    await tx`
      update assets set state = ${tooLarge ? 'rejected' : 'uploaded'}, reject_code = ${tooLarge ? 'too_large' : null}, bytes = ${size}
      where id = ${assetId} and state = 'awaiting_upload'`;
    if (!tooLarge) await enqueue(tx, { type: 'normalize_photo', dedupeKey: `photo:${assetId}`, projectId: id, payload: { assetId }, priority: 20 });
    const [left] = await tx<{ n: number }[]>`select count(*)::int as n from assets where project_id = ${id} and state = 'awaiting_upload'`;
    if (left!.n === 0) await track(ctx, tx, 'upload_finished', { projectId: id, photos: (await photoCount(tx, id)) });
  });
}

const photoCount = async (db: Db, id: string) =>
  (await db<{ n: number }[]>`select count(*)::int as n from assets where project_id = ${id} and kind = 'photo' and state <> 'rejected'`)[0]!.n;

const withoutPhotos = (draft: Draft, gone: Set<string>): Draft => ({
  ...draft, photos: draft.photos.filter((x) => !gone.has(x.assetId)),
  coverAssetId: draft.coverAssetId && gone.has(draft.coverAssetId) ? null : draft.coverAssetId,
  endingAssetId: draft.endingAssetId && gone.has(draft.endingAssetId) ? null : draft.endingAssetId,
});

/** A photo inside a film someone may have paid for leaves the draft but keeps its files until the project is purged. */
export async function removePhoto(ctx: Ctx, user: User, id: string, version: number, assetId: string): Promise<{ version: number; draft: Draft }> {
  const asset = await ownedPhoto(ctx, user, id, assetId);
  const result = await ctx.sql.begin(async (tx) => {
    const p = await ownedProject(tx, user, id, true);
    if (p.version !== version) throw conflict();
    const [order] = await tx`select 1 from orders where project_id = ${id} and payment_state <> 'expired' limit 1`;
    const draft = withoutPhotos(p.draft, new Set([assetId]));
    const next = await writeDraft(tx, p, draft);
    if (!order) {
      await tx`update jobs set state = 'cancelled', lease_token = null, finished_at = now() where dedupe_key = ${`photo:${assetId}`} and state in ('queued', 'running')`;
      await tx`delete from assets where id = ${assetId}`;
    }
    return { version: next, draft, erase: !order };
  });
  if (result.erase) await ctx.storage.removePrefix(asset.private_key);
  return { version: result.version, draft: result.draft };
}

/** Gives up on uploads that never arrived, so an abandoned tab does not block the film. */
export async function dropStaleUploads(ctx: Ctx): Promise<void> {
  const stale = await ctx.sql<{ project_id: string }[]>`
    select distinct project_id from assets where state = 'awaiting_upload' and created_at < now() - interval '24 hours'`;
  for (const { project_id } of stale) {
    const keys = await ctx.sql.begin(async (tx) => {
      const [p] = await tx<ProjectRow[]>`select * from projects where id = ${project_id} for update`;
      const rows = await tx<{ id: string; private_key: string }[]>`
        delete from assets where project_id = ${project_id} and state = 'awaiting_upload' and created_at < now() - interval '24 hours' returning id, private_key`;
      if (p?.draft)
        await tx`update projects set version = version + 1, draft = ${json(tx, withoutPhotos(DraftSchema.parse(p.draft), new Set(rows.map((r) => r.id))))} where id = ${project_id}`;
      return rows.map((r) => r.private_key);
    });
    for (const k of keys) await ctx.storage.removePrefix(k);
  }
}

/* ---------- story ---------- */

export type StoryAction = { version: number; action: 'write' | 'shorter' | 'casual' | 'own-words'; beat?: Beat };
export type StoryOutcome = { version: number; draft: Draft; followUp: { answer: string; question: string } | null; attemptsLeft: number };

export async function runStory(ctx: Ctx, user: User, id: string, input: StoryAction): Promise<StoryOutcome> {
  const p = await ownedProject(ctx.sql, user, id);
  if (p.version !== input.version) throw conflict();
  const { draft } = p;
  const answered = BEATS.filter((b) => draft.answers[BEAT_SOURCE[b]].trim());
  if (answered.length === 0) throw new AppError(400, 'no_answers', 'Answer at least one question first. A few words are enough.');
  const kept = new Map(draft.script.map((s) => [s.beat, s]));
  const commit = async (next: Paragraph[], followUp: StoryOutcome['followUp'], attempts = p.story_attempts): Promise<StoryOutcome> => {
    for (const n of next) kept.set(n.beat, n);
    const script = BEATS.flatMap((b) => (kept.has(b) && (answered.includes(b) || kept.get(b)!.locked) ? [kept.get(b)!] : []));
    const updated = DraftSchema.parse({ ...draft, script });
    const version = next.length ? await ctx.sql.begin((tx) => writeDraft(tx, p, updated)) : p.version;
    return { version, draft: next.length ? updated : draft, followUp, attemptsLeft: Math.max(0, LIMITS.storyAttempts - attempts) };
  };
  const paragraph = (beat: Beat, sentences: Paragraph['sentences'], origin: Paragraph['origin']): Paragraph =>
    ({ beat, sentences, text: joinSentences({ beat, sentences }).slice(0, LIMITS.paragraphChars), origin, locked: false, approved: false });

  if (input.action === 'own-words') {
    const targets = (input.beat ? [input.beat] : answered).filter((b) => answered.includes(b) && !kept.get(b)?.locked);
    return commit(targets.map((b) => paragraph(b, ownWords(storyInput(draft), b), 'own')), null);
  }

  const paid = await hasPaidOrder(ctx.sql, id);
  if (!paid) await requireFreeBudget(ctx);
  await rateLimit(ctx, `story:${user.id}`, 30, 86400);
  const record = (kind: string, usage: { inputTokens: number; outputTokens: number }) => ctx.sql`
    insert into usage_events (project_id, kind, units, cost_micros, paid)
    values (${id}, ${kind}, ${usage.inputTokens + usage.outputTokens}, ${ctx.story.costMicros(usage)}, ${paid})`;
  const failed = async (kind: string, e: unknown): Promise<never> => {
    if (!(e instanceof StoryUnavailable)) throw e;
    await record(kind, e.usage);
    throw new AppError(503, 'story_unavailable', 'We could not write this right now. Use your own words, or try again in a minute.', { cause: e.code });
  };

  if (input.action !== 'write') {
    const current = input.beat && kept.get(input.beat);
    if (!current) throw new AppError(400, 'no_paragraph', 'There is no paragraph to change yet.');
    if (current.locked) throw new AppError(409, 'locked', 'Unlock this paragraph before changing it.');
    const [used] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from usage_events where project_id = ${id} and kind = 'story_revise'`;
    if (used!.n >= 12) throw new AppError(429, 'story_limit', 'You have used every rewrite for this film. You can still edit the words yourself.');
    const result = await ctx.story.revise(storyInput(draft), current, input.action).catch((e: unknown) => failed('story_revise', e));
    await record('story_revise', result.usage);
    return commit(result.paragraphs.map((w) => paragraph(w.beat, w.sentences, 'written')), null);
  }

  const targets = answered.filter((b) => !kept.get(b)?.locked);
  if (targets.length === 0) throw new AppError(409, 'locked', 'Every paragraph is locked. Unlock one to write it again.');
  const [claimed] = await ctx.sql<{ story_attempts: number }[]>`
    update projects set story_attempts = story_attempts + 1 where id = ${id} and story_attempts < ${LIMITS.storyAttempts} returning story_attempts`;
  if (!claimed) throw new AppError(429, 'story_limit', 'You have used all three drafts. You can still edit the words yourself.');
  const giveBack = () => ctx.sql`update projects set story_attempts = greatest(0, story_attempts - 1) where id = ${id}`;
  try {
    const result = await ctx.story.write(storyInput(draft), targets).catch((e: unknown) => failed('story_write', e));
    await record('story_write', result.usage);
    if (result.followUp) await giveBack();
    return await commit(
      result.paragraphs.map((w) => paragraph(w.beat, w.sentences, ctx.story.demo ? 'own' : 'written')), result.followUp,
      claimed.story_attempts - (result.followUp ? 1 : 0),
    );
  } catch (e) {
    if (e instanceof AppError && e.code === 'story_unavailable') await giveBack();
    throw e;
  }
}

/* ---------- preview ---------- */

export type NarrationLine = { key: ClipKey; text: string; cacheKey: string };

export const narrationCacheKey = (speech: Speech, text: string, voice: Draft['settings']['voice']) =>
  sha256(canonicalJson({ text, engine: speech.engine, voice: speech.voiceId(voice) }));

/** The spoken text for each clip. The key covers everything that changes the audio and nothing that does not. */
export function narrationLines(speech: Speech, draft: Draft): NarrationLine[] {
  if (draft.settings.narration !== 'voice') return [];
  const line = (key: ClipKey, raw: string): NarrationLine => {
    const text = spokenText(raw.trim(), draft);
    return { key, text, cacheKey: narrationCacheKey(speech, text, draft.settings.voice) };
  };
  return [...draft.script.filter((x) => x.text.trim()).map((x) => line(x.beat, x.text)), line('closing', draft.dedication)];
}

export async function requestPreview(ctx: Ctx, user: User, id: string, version: number): Promise<{ revisionId: string }> {
  await rateLimit(ctx, `preview:${user.id}`, 60, 3600);
  return ctx.sql.begin(async (tx) => {
    const p = await ownedProject(tx, user, id, true);
    if (p.version !== version) throw conflict();
    const [current] = await tx<{ id: string; state: string }[]>`
      select id, state from revisions where id = ${p.current_revision_id} and project_version = ${version}`;
    if (current && current.state !== 'failed') return { revisionId: current.id };

    const [order] = await tx<{ corrections_allowed: number; open: boolean }[]>`
      select corrections_allowed, (correction_deadline > now() and (select count(*) from exports e
        where e.order_id = orders.id and e.edition > 1 and e.state <> 'failed') < corrections_allowed) as open
      from orders where project_id = ${id} and payment_state in ('paid', 'refund_requested') and not duplicate`;
    if (order && !order.open)
      throw new AppError(409, 'film_finished', 'You have already bought this film. New previews are available while a correction is open.');

    const problems = draftProblems(p.draft);
    const states = new Map((await tx<{ id: string; state: string }[]>`select id, state from assets where project_id = ${id} and kind = 'photo'`).map((a) => [a.id, a.state]));
    const waiting = p.draft.photos.filter((x) => states.get(x.assetId) !== 'ready').length;
    if (waiting) problems.push({ field: 'photos', message: `${waiting} ${waiting === 1 ? 'photo is' : 'photos are'} not ready yet. Wait, retry or remove them.` });
    const seconds = estimateSeconds(p.draft);
    if (seconds > 150) problems.push({ field: 'script', message: `This film would run about ${Math.round(seconds)} seconds. Shorten it to stay under two minutes.` });
    if (problems.length) throw new AppError(422, 'not_ready', problems[0]!.message, problems);

    const lines = narrationLines(ctx.speech, p.draft);
    let fresh = 0;
    let cost = 0;
    if (lines.length) {
      const cached = new Set((await tx<{ cache_key: string }[]>`
        select cache_key from narration_clips where project_id = ${id} and cache_key in ${tx(lines.map((l) => l.cacheKey))}`).map((c) => c.cache_key));
      for (const l of lines.filter((x) => !cached.has(x.cacheKey))) {
        fresh += l.text.length;
        cost += ctx.speech.costMicros(l.text);
      }
      const limit = LIMITS.narrationChars + (order ? order.corrections_allowed * LIMITS.correctionChars : 0);
      if (p.narration_chars + fresh > limit)
        throw new AppError(429, 'narration_limit', 'This film has used all of its voice recordings. Restore an earlier wording, or switch to on-screen words.');
    }
    if (!order) {
      // One budget check at a time, so simultaneous previews cannot all fit into the same last dollar.
      await tx`select pg_advisory_xact_lock(724002)`;
      await requireFreeBudget(ctx, tx, cost);
    }
    const [rev] = await tx<{ id: string }[]>`
      insert into revisions (project_id, revision_number, project_version, content, reserved_chars, reserved_micros)
      values (${id}, (select coalesce(max(revision_number), 0) + 1 from revisions where project_id = ${id}), ${version}, ${json(tx, p.draft)},
        ${fresh}, ${order ? 0 : cost}) returning id`;
    await tx`update projects set current_revision_id = ${rev!.id}, narration_chars = narration_chars + ${fresh}, last_active_at = now(), expires_at = ${nextExpiry(tx)} where id = ${id}`;
    await enqueue(tx, { type: 'prepare_preview', dedupeKey: `preview:${rev!.id}`, projectId: id, payload: { revisionId: rev!.id }, priority: 50 });
    await track(ctx, tx, 'story_approved', { projectId: id, photos: p.draft.photos.length });
    return { revisionId: rev!.id };
  });
}

/** Returns whatever part of a preview's reservation was never recorded. Safe to call more than once. */
export async function settleReservation(tx: Tx, revisionId: string) {
  const [rev] = await tx<{ project_id: string; reserved_chars: number }[]>`select project_id, reserved_chars from revisions where id = ${revisionId} for update`;
  if (!rev) return;
  await tx`update projects set narration_chars = greatest(0, narration_chars - ${rev.reserved_chars}) where id = ${rev.project_id}`;
  await tx`update revisions set reserved_chars = 0, reserved_micros = 0 where id = ${revisionId}`;
}

export async function getPreview(ctx: Ctx, user: User, id: string): Promise<PreviewView> {
  const p = await ownedProject(ctx.sql, user, id);
  const [rev] = await ctx.sql<{ manifest: Manifest }[]>`select manifest from revisions where id = ${p.current_revision_id} and state = 'ready'`;
  if (!rev) throw new AppError(404, 'no_preview', 'The preview is not ready yet.');
  const assets = await ctx.sql<{ id: string; kind: string; private_key: string }[]>`select id, kind, private_key from assets where project_id = ${id}`;
  const byId = new Map(assets.map((a) => [a.id, a]));
  const photoIds = [...new Set(rev.manifest.scenes.flatMap((s) => s.photos.map((x) => x.assetId)))];
  if ([...photoIds, ...rev.manifest.narration.map((n) => n.assetId)].some((x) => !byId.has(x)))
    throw new AppError(409, 'preview_stale', 'A photo in this preview was removed. Update the preview.');
  const photos = await Promise.all(photoIds.map(async (x) => [x, {
    image: await stableUrl(ctx, photoKey(byId.get(x)!, 'preview')), backdrop: await stableUrl(ctx, photoKey(byId.get(x)!, 'backdrop')),
  }] as const));
  const narration = await Promise.all(rev.manifest.narration.map(async (n) => [n.assetId, await stableUrl(ctx, byId.get(n.assetId)!.private_key)] as const));
  return { manifest: rev.manifest, urls: { photos: Object.fromEntries(photos), narration: Object.fromEntries(narration), staticBase: '/film' } };
}

/** Speaks the name inside a full sentence. Asking again returns the same recording. */
export async function nameSample(
  ctx: Ctx, user: User, id: string, voice: Draft['settings']['voice'], spokenName: string,
): Promise<{ state: 'ready'; url: string } | { state: 'working' | 'failed' }> {
  await ownedProject(ctx.sql, user, id);
  const text = `This one is for you, ${spokenName}. Happy birthday.`;
  const cacheKey = narrationCacheKey(ctx.speech, text, voice);
  const [clip] = await ctx.sql<{ private_key: string }[]>`
    select a.private_key from narration_clips c join assets a on a.id = c.asset_id where c.project_id = ${id} and c.cache_key = ${cacheKey}`;
  if (clip) return { state: 'ready', url: await stableUrl(ctx, clip.private_key) };
  const dedupeKey = `name:${id}:${cacheKey}`;
  const [job] = await ctx.sql<{ state: string; resting: boolean }[]>`
    select state, finished_at > now() - interval '15 seconds' as resting from jobs where dedupe_key = ${dedupeKey}`;
  if (job && (job.state === 'queued' || job.state === 'running')) return { state: 'working' };
  // Report a failure once, then let the customer try again after a short rest.
  if (job?.resting && job.state !== 'done') return { state: 'failed' };
  await rateLimit(ctx, `name:${id}`, 15, 86400);
  await requireFreeBudget(ctx);
  if (job) await ctx.sql`delete from jobs where dedupe_key = ${dedupeKey} and state not in ('queued', 'running')`;
  await enqueue(ctx.sql, { type: 'name_sample', dedupeKey, projectId: id, payload: { text, voice }, priority: 60 });
  return { state: 'working' };
}
