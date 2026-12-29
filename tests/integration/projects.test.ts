import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  completeUpload, createProject, retryUpload, deleteProject, downloadUrl, getPreview, nameSample, orderView, projectView, removePhoto, requestCode, requestPreview, requestUploads, runMaintenance, runStory,
  saveDraft, startCheckout, submitCorrection, verifyCode,
} from '@memoryfilm/services';
import type { Ctx, User } from '@memoryfilm/services';
import { StoryUnavailable } from '@memoryfilm/story';
import { LIGHT, drain } from '../../apps/worker/src/runner.ts';
import { addPhotos, checkout, readyFilm, signIn, startContext } from './harness.ts';

let env: Awaited<ReturnType<typeof startContext>>;
let ctx: Ctx;
let user: User;
let n = 0;
const who = { recipientName: 'Mom', spokenName: '', creatorName: 'Dani', pov: 'I' as const };
const versionOf = async (id: string) => (await projectView(ctx, user, id)).version;
beforeAll(async () => { env = await startContext(); ctx = env.ctx; });
afterAll(() => env.stop());
beforeEach(async () => { user = await signIn(ctx, `maker${n++}@example.com`); });

describe('sign-in codes', () => {
  it('stops guessing after five tries, even with the right code', async () => {
    const { demoCode } = await requestCode(ctx, 'guess@example.com', 'x');
    const wrong = demoCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await expect(verifyCode(ctx, 'guess@example.com', wrong, 'x')).rejects.toMatchObject({ code: 'bad_code' });
    await expect(verifyCode(ctx, 'guess@example.com', demoCode!, 'x')).rejects.toMatchObject({ code: 'bad_code' });
  });
  it('works once and only for the same email', async () => {
    const { demoCode } = await requestCode(ctx, 'once@example.com', 'x');
    await expect(verifyCode(ctx, 'other@example.com', demoCode!, 'x')).rejects.toMatchObject({ code: 'bad_code' });
    await verifyCode(ctx, 'once@example.com', demoCode!, 'x');
    await expect(verifyCode(ctx, 'once@example.com', demoCode!, 'x')).rejects.toMatchObject({ code: 'bad_code' });
  });
  it('limits how many codes one address can be sent', async () => {
    for (let i = 0; i < 5; i++) await requestCode(ctx, 'flood@example.com', 'x');
    await expect(requestCode(ctx, 'flood@example.com', 'x')).rejects.toMatchObject({ status: 429 });
  });
});

describe('ownership', () => {
  it('hides every operation from another signed-in customer', async () => {
    const film = await readyFilm(ctx, user);
    const { orderId } = await checkout(ctx, user, film);
    const stranger = await signIn(ctx, `stranger${n}@example.com`);
    const rev = { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! };
    const attempts = [
      () => projectView(ctx, stranger, film.id), () => saveDraft(ctx, stranger, film.id, film.view.version, film.view.draft),
      () => requestUploads(ctx, stranger, film.id, film.view.version, [{ name: 'a.jpg', size: 5, type: 'image/jpeg' }]), () => completeUpload(ctx, stranger, film.id, film.photos[0]!),
      () => removePhoto(ctx, stranger, film.id, film.view.version, film.photos[0]!), () => runStory(ctx, stranger, film.id, { version: 1, action: 'own-words' }),
      () => requestPreview(ctx, stranger, film.id, film.view.version), () => getPreview(ctx, stranger, film.id), () => nameSample(ctx, stranger, film.id, 'june', 'Mom'),
      () => startCheckout(ctx, stranger, film.id, rev), () => orderView(ctx, stranger, orderId), () => downloadUrl(ctx, stranger, orderId),
      () => submitCorrection(ctx, stranger, orderId, rev.revisionId), () => deleteProject(ctx, stranger, film.id),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ status: 404 });
  });
  it('does not let a customer put someone else’s photo in their film', async () => {
    const theirs = await readyFilm(ctx, await signIn(ctx, `owner${n}@example.com`));
    const { id } = await createProject(ctx, user, who);
    const v = await projectView(ctx, user, id);
    await expect(saveDraft(ctx, user, id, v.version, { ...v.draft, photos: theirs.view.draft.photos })).rejects.toMatchObject({ code: 'unknown_photo' });
  });
  it('gives Supabase’s public roles no access to any table', async () => {
    const rows = await ctx.sql`select tablename from pg_tables where schemaname = 'public' and not rowsecurity and tablename <> 'schema_migrations'`;
    expect(rows).toHaveLength(0);
  });
});

describe('drafts', () => {
  it('keeps the newer edit when two tabs save', async () => {
    const { id } = await createProject(ctx, user, who);
    const { version, draft } = await projectView(ctx, user, id);
    const results = await Promise.allSettled(['A', 'B'].map((x) => saveDraft(ctx, user, id, version, { ...draft, dedication: x })));
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: 'version_conflict' });
  });
  it('allows two unfinished films at a time', async () => {
    const made = await Promise.allSettled([1, 2, 3].map(() => createProject(ctx, user, who)));
    expect(made.filter((m) => m.status === 'fulfilled')).toHaveLength(2);
  });
});

describe('photos', () => {
  it('prepares real files in the worker and rejects a disguised one without losing the others', async () => {
    const { id } = await createProject(ctx, user, who);
    const [good] = await addPhotos(ctx, user, id, 1);
    const { tickets } = await requestUploads(ctx, user, id, await versionOf(id), [{ name: 'evil.jpg', size: 20, type: 'image/jpeg' }]);
    await expect(completeUpload(ctx, user, id, tickets[0]!.assetId)).rejects.toMatchObject({ code: 'not_uploaded' });
    await ctx.storage.put(`projects/${id}/photos/${tickets[0]!.assetId}/original`, Buffer.from('<script>alert(1)'), 'image/jpeg');
    await completeUpload(ctx, user, id, tickets[0]!.assetId);
    await drain(ctx, LIGHT);
    const { assets } = await projectView(ctx, user, id);
    expect(assets.find((a) => a.id === good)).toMatchObject({ state: 'ready', width: 1200, height: 900 });
    expect(assets.find((a) => a.id !== good)).toMatchObject({ state: 'rejected', problem: expect.stringContaining('not a JPEG') });
    expect(await ctx.storage.list(`projects/${id}/photos/${good}`)).toHaveLength(5);
  });
  it('refuses more than 24 photos, big files and other types', async () => {
    const { id } = await createProject(ctx, user, who);
    const f = async (count: number, size = 10, name = 'a.jpg', type = 'image/jpeg') => requestUploads(ctx, user, id, await versionOf(id), Array.from({ length: count }, () => ({ name, size, type })));
    await expect(f(1, 21 * 1024 * 1024)).rejects.toMatchObject({ status: 413 });
    await expect(f(1, 10, 'a.pdf', 'application/pdf')).rejects.toMatchObject({ status: 415 });
    await f(20);
    await expect(f(5)).rejects.toMatchObject({ code: 'too_many_photos' });
  });
  it('makes a stale tab reload before it adds or removes photos', async () => {
    const { id, version } = await createProject(ctx, user, who);
    await saveDraft(ctx, user, id, version, { ...(await projectView(ctx, user, id)).draft, dedication: 'From the other tab.' });
    await expect(requestUploads(ctx, user, id, version, [{ name: 'a.jpg', size: 5, type: 'image/jpeg' }])).rejects.toMatchObject({ code: 'version_conflict' });
    const [photo] = await addPhotos(ctx, user, id, 1);
    await expect(removePhoto(ctx, user, id, version, photo!)).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await projectView(ctx, user, id)).draft.dedication).toBe('From the other tab.');
  });
  it('adds nothing when upload links cannot be signed', async () => {
    const { id, version } = await createProject(ctx, user, who);
    const sign = vi.spyOn(ctx.storage, 'signedUpload').mockRejectedValueOnce(new Error('storage down'));
    await expect(requestUploads(ctx, user, id, version, [{ name: 'a.jpg', size: 5, type: 'image/jpeg' }])).rejects.toThrow('storage down');
    sign.mockRestore();
    expect(await projectView(ctx, user, id)).toMatchObject({ version, assets: [] });
  });
  it('finishes an upload whose confirmation was lost instead of asking for it again', async () => {
    const { id, version } = await createProject(ctx, user, who);
    const { tickets } = await requestUploads(ctx, user, id, version, [{ name: 'a.jpg', size: 5, type: 'image/jpeg' }]);
    const assetId = tickets[0]!.assetId;
    expect((await retryUpload(ctx, user, id, assetId)).upload).not.toBeNull();
    await ctx.storage.put(`projects/${id}/photos/${assetId}/original`, Buffer.from('12345'), 'image/jpeg');
    expect(await retryUpload(ctx, user, id, assetId)).toEqual({ assetId, upload: null });
    expect((await projectView(ctx, user, id)).assets[0]!.state).toBe('uploaded');
  });
  it('gives up on abandoned uploads after a day', async () => {
    const { id } = await createProject(ctx, user, who);
    await addPhotos(ctx, user, id, 1);
    await requestUploads(ctx, user, id, await versionOf(id), [{ name: 'lost.jpg', size: 5, type: 'image/jpeg' }]);
    await ctx.sql`update assets set created_at = now() - interval '25 hours' where project_id = ${id}`;
    await runMaintenance(ctx);
    expect((await projectView(ctx, user, id)).draft.photos).toHaveLength(1);
  });
});

describe('story', () => {
  const answers = { habit: 'You whistle.', moment: 'We got lost.', change: '' };
  const start = async () => {
    const { id } = await createProject(ctx, user, who);
    const v = await projectView(ctx, user, id);
    return { id, version: (await saveDraft(ctx, user, id, v.version, { ...v.draft, answers })).version };
  };
  it('leaves out unanswered questions and never touches locked words', async () => {
    const { id, version } = await start();
    const first = await runStory(ctx, user, id, { version, action: 'write' });
    expect(first.draft.script.map((p) => p.beat)).toEqual(['opening', 'moment']);
    const script = first.draft.script.map((p) => (p.beat === 'opening' ? { ...p, text: 'My own line.', locked: true } : p));
    const saved = await saveDraft(ctx, user, id, first.version, { ...first.draft, script });
    const again = await runStory(ctx, user, id, { version: saved.version, action: 'write' });
    expect(again.draft.script[0]!.text).toBe('My own line.');
    await expect(runStory(ctx, user, id, { version: again.version, action: 'shorter', beat: 'opening' })).rejects.toMatchObject({ code: 'locked' });
  });
  it('uses long or choppy answers in full when asked for own words', async () => {
    const { id } = await createProject(ctx, user, who);
    const v = await projectView(ctx, user, id);
    const choppy = 'You wave. '.repeat(110).trim();
    const dictated = 'and then we kept driving '.repeat(47).trim();
    const saved = await saveDraft(ctx, user, id, v.version, { ...v.draft, answers: { habit: choppy, moment: dictated, change: '' } });
    const { draft } = await runStory(ctx, user, id, { version: saved.version, action: 'own-words' });
    expect(draft.script.map((p) => p.text)).toEqual([choppy, `${dictated}.`]);
  });
  it('allows three drafts, does not charge for an outage, and always leaves own words', async () => {
    const { id, version } = await start();
    const down = vi.spyOn(ctx.story, 'write').mockRejectedValueOnce(new StoryUnavailable('story_http_500'));
    await expect(runStory(ctx, user, id, { version, action: 'write' })).rejects.toMatchObject({ status: 503 });
    down.mockRestore();
    let v = version;
    for (let i = 0; i < 3; i++) v = (await runStory(ctx, user, id, { version: v, action: 'write' })).version;
    await expect(runStory(ctx, user, id, { version: v, action: 'write' })).rejects.toMatchObject({ code: 'story_limit' });
    expect((await runStory(ctx, user, id, { version: v, action: 'own-words' })).draft.script).toHaveLength(2);
  });
});

describe('preview', () => {
  it('records only what changed', async () => {
    const speak = vi.spyOn(ctx.speech, 'synthesize');
    const film = await readyFilm(ctx, user);
    expect(speak).toHaveBeenCalledTimes(4);
    const remake = async (edit: (d: typeof film.view.draft) => typeof film.view.draft) => {
      const v = await projectView(ctx, user, film.id);
      speak.mockClear();
      const { version } = await saveDraft(ctx, user, film.id, v.version, edit(v.draft));
      await requestPreview(ctx, user, film.id, version);
      await drain(ctx, LIGHT);
      expect((await projectView(ctx, user, film.id)).revision!.state).toBe('ready');
      return speak.mock.calls.map((c) => c[0]);
    };
    expect(await remake((d) => ({ ...d, settings: { ...d.settings, music: 'sunday-table' }, photos: [...d.photos].reverse() }))).toEqual([]);
    expect(await remake((d) => ({ ...d, script: d.script.map((p) => (p.beat === 'moment' ? { ...p, text: 'A new sentence.' } : p)) }))).toEqual(['A new sentence.']);
    speak.mockRestore();
  });
  it('counts narration when a preview is requested, and skips previews that were replaced', async () => {
    const film = await readyFilm(ctx, user);
    const speak = vi.spyOn(ctx.speech, 'synthesize');
    const long = (tag: string) => `${tag} ${'and we laughed about it '.repeat(45)}`.trim();
    const used = async () => (await ctx.sql<{ n: number }[]>`select narration_chars as n from projects where id = ${film.id}`)[0]!.n;
    const before = await used();
    let refused = 0;
    for (let i = 0; i < 9; i++) {
      const v = await projectView(ctx, user, film.id);
      const { version } = await saveDraft(ctx, user, film.id, v.version, { ...v.draft, script: v.draft.script.map((p) => (p.beat === 'moment' ? { ...p, text: long(`Take ${i}`) } : p)) });
      await requestPreview(ctx, user, film.id, version).catch((e: { code: string }) => { expect(e.code).toBe('narration_limit'); refused++; });
    }
    expect(refused).toBeGreaterThan(0);
    await drain(ctx, LIGHT);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(await used()).toBe(before + speak.mock.calls[0]![0].length);
    speak.mockRestore();
  });
  it('gives the allowance back when a preview fails', async () => {
    const film = await readyFilm(ctx, user);
    const read = async () => (await ctx.sql`select narration_chars, (select coalesce(sum(reserved_chars), 0)::int from revisions where project_id = ${film.id}) as reserved from projects where id = ${film.id}`)[0];
    const before = await read();
    const { version } = await saveDraft(ctx, user, film.id, film.view.version, { ...film.view.draft, dedication: 'Something entirely new.' });
    await requestPreview(ctx, user, film.id, version);
    expect(await read()).not.toEqual(before);
    const speak = vi.spyOn(ctx.speech, 'synthesize').mockRejectedValue(new Error('down'));
    await ctx.sql`update jobs set attempts = 2 where type = 'prepare_preview' and state = 'queued'`;
    await drain(ctx, LIGHT);
    speak.mockRestore();
    expect((await projectView(ctx, user, film.id)).revision!.state).toBe('failed');
    expect(await read()).toEqual(before);
  });
  it('explains what is missing instead of guessing', async () => {
    const { id } = await createProject(ctx, user, who);
    const v = await projectView(ctx, user, id);
    await expect(requestPreview(ctx, user, id, v.version)).rejects.toMatchObject({ status: 422, message: expect.stringContaining('at least 8 photos') });
  });
  it('serves signed links and no storage paths of other files', async () => {
    const film = await readyFilm(ctx, user);
    const { manifest, urls } = await getPreview(ctx, user, film.id);
    expect(Object.keys(urls.photos)).toHaveLength(8);
    expect(Object.keys(urls.narration)).toHaveLength(manifest.narration.length);
    expect(JSON.stringify(manifest)).not.toContain('/api/storage');
  });
  it('stops free work at the daily ceiling', async () => {
    const film = await readyFilm(ctx, user);
    await ctx.sql`insert into usage_events (kind, units, cost_micros) values ('speech', 1, 6000000)`;
    const { version } = await saveDraft(ctx, user, film.id, film.view.version, film.view.draft);
    await expect(requestPreview(ctx, user, film.id, version)).rejects.toMatchObject({ code: 'daily_limit' });
    await ctx.sql`delete from usage_events where cost_micros = 6000000`;
  });
});
