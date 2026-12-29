import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { connect } from '@memoryfilm/db';
import { migrate } from '@memoryfilm/db/migrate';
import type { Manifest } from '@memoryfilm/contracts';
import {
  completeUpload, createContext, createProject, orderView, projectView, readConfig, requestCode, requestPreview, requestUploads, saveDraft, startCheckout, userFromToken, verifyCode,
} from '@memoryfilm/services';
import type { Ctx, DemoPayments, User } from '@memoryfilm/services';
import { LIGHT, drain } from '../../apps/worker/src/runner.ts';
import { filmDraft } from '../helpers.ts';

const BASE = process.env.TEST_DATABASE_URL ?? 'postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm';

export async function startContext(overrides: Partial<Ctx> = {}, env: Record<string, string> = {}) {
  const name = `mf_test_${randomBytes(6).toString('hex')}`;
  const admin = connect(BASE, { max: 1 });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(BASE);
  url.pathname = `/${name}`;
  const dataDir = await mkdtemp(path.join(tmpdir(), 'mf-int-'));
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url.href, DATA_DIR: dataDir, SPEECH_PROVIDER: 'silent', STORY_PROVIDER: 'local', ...env });
  const ctx = createContext(config, overrides);
  await migrate(ctx.sql);
  return {
    ctx, dataDir,
    async stop() {
      await ctx.sql.end({ timeout: 2 });
      await admin.unsafe(`drop database ${name} with (force)`);
      await admin.end();
      await rm(dataDir, { recursive: true, force: true });
    },
    mail: async () => {
      const dir = path.join(dataDir, 'outbox');
      const names = await readdir(dir).catch(() => [] as string[]);
      return Promise.all(names.map(async (f) => JSON.parse(await readFile(path.join(dir, f), 'utf8')) as { to: string; subject: string; text: string }));
    },
  };
}

export async function signIn(ctx: Ctx, email: string): Promise<User> {
  const { demoCode } = await requestCode(ctx, email, 'test');
  const { token } = await verifyCode(ctx, email, demoCode!, 'test');
  return (await userFromToken(ctx, token))!;
}

let picture: Buffer;
export async function addPhotos(ctx: Ctx, user: User, projectId: string, count: number) {
  picture ??= await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#b06040' } }).jpeg().toBuffer();
  const { tickets } = await requestUploads(ctx, user, projectId, (await projectView(ctx, user, projectId)).version, Array.from({ length: count }, (_, i) => ({ name: `p${i}.jpg`, size: picture.length, type: 'image/jpeg' })));
  for (const t of tickets) {
    await ctx.storage.put(`projects/${projectId}/photos/${t.assetId}/original`, picture, 'image/jpeg');
    await completeUpload(ctx, user, projectId, t.assetId);
  }
  return tickets.map((t) => t.assetId);
}

/** Everything up to a watched preview. Photos skip the decoder, which has its own tests. */
export async function readyFilm(ctx: Ctx, user: User) {
  const { id } = await createProject(ctx, user, { recipientName: 'Mom', spokenName: '', creatorName: 'Dani', pov: 'I' });
  const photos = await addPhotos(ctx, user, id, 8);
  for (const a of photos) for (const n of ['display', 'preview', 'thumb', 'backdrop']) await ctx.storage.put(`projects/${id}/photos/${a}/${n}.jpg`, picture, 'image/jpeg');
  await ctx.sql`update assets set state = 'ready', digest = id::text, width = 1200, height = 900 where project_id = ${id}`;
  await ctx.sql`update jobs set state = 'done' where type = 'normalize_photo'`;
  const view = await projectView(ctx, user, id);
  const { version } = await saveDraft(ctx, user, id, view.version, filmDraft(photos));
  await requestPreview(ctx, user, id, version);
  await drain(ctx, LIGHT);
  return { id, photos, view: await projectView(ctx, user, id) };
}

export async function checkout(ctx: Ctx, user: User, film: Awaited<ReturnType<typeof readyFilm>>) {
  const { url } = await startCheckout(ctx, user, film.id, { revisionId: film.view.revision!.id, manifestDigest: film.view.revision!.manifestDigest! });
  const [order] = await ctx.sql<{ id: string; checkout_session_id: string }[]>`select id, checkout_session_id from orders where project_id = ${film.id} order by created_at desc limit 1`;
  return { url, orderId: order!.id, session: order!.checkout_session_id, demo: ctx.payments as DemoPayments };
}
export const stateOf = async (ctx: Ctx, user: User, id: string) => (await orderView(ctx, user, id)).state;

const films = new Map<number, string>();
/** A real, valid MP4 of the right length, standing in for the slow browser render. */
export async function fakeRender({ manifest, output }: { manifest: Manifest; output: string }) {
  const seconds = manifest.durationInFrames / 30;
  let file = films.get(seconds);
  if (!file || !existsSync(file)) {
    file = path.join(tmpdir(), `mf-fake-${process.pid}-${manifest.durationInFrames}.mp4`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x996644:s=1920x1080:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=220:d=${seconds}:r=48000`,
      '-af', 'volume=3', '-ac', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', String(seconds), file]);
    films.set(seconds, file);
  }
  await copyFile(file, output);
}
