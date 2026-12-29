/**
 * The decisive purchase drill. Runs the production build and a real worker against its own database, then
 * breaks things on purpose: the buyer's browser closes during payment, the callback repeats, the worker is
 * killed mid-render and the mail fails. A second order fails for good and is refunded.
 *
 *   pnpm build && pnpm drill
 *
 * Payments come from the built-in stand-in for Stripe. It signs real-shaped events, but it is not Stripe.
 */
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium, devices } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { connect } from '@memoryfilm/db';
import { migrate } from '@memoryfilm/db/migrate';
import type { Manifest } from '@memoryfilm/contracts';
import { createContext, enrollOperator, loadRootEnv, readConfig, reconcile, runMaintenance, totp } from '@memoryfilm/services';
import type { DemoPayments } from '@memoryfilm/services';

loadRootEnv();
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const OUT = path.resolve('docs/release/drill');
const PHOTOS = path.resolve('tests/fixtures/rosa/photos');
const root = process.cwd();
const started = Date.now();
const record: { at: string; check: string; result: unknown }[] = [];
const note = (check: string, result: unknown) => {
  const at = `${((Date.now() - started) / 1000).toFixed(0)}s`;
  record.push({ at, check, result });
  console.log(at.padStart(6), check, JSON.stringify(result));
};
const must = (ok: unknown, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); };
const short = (id: string) => `${id.slice(0, 8)}…`;

/* ---------- an isolated copy of the service ---------- */
const adminUrl = process.env.DATABASE_URL ?? 'postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm';
const name = `mf_drill_${Date.now()}`;
const admin = connect(adminUrl, { max: 1 });
await admin.unsafe(`create database ${name}`);
const url = new URL(adminUrl);
url.pathname = `/${name}`;
const dataDir = await mkdtemp(path.join(tmpdir(), 'mf-drill-'));
if (existsSync('.data/voices')) await symlink(path.resolve('.data/voices'), path.join(dataDir, 'voices'));
const env: Record<string, string> = {
  ...(process.env as Record<string, string>), NODE_ENV: 'production', ALLOW_DEMO_PROVIDERS: '1', DATABASE_URL: url.href, DATA_DIR: dataDir, APP_URL: BASE, PORT: String(PORT), WORKER_PORT: '3101',
  APP_SECRET: randomUUID() + randomUUID(), OPERATOR_EMAILS: 'operator@example.com', PAYMENT_PROVIDER: 'demo', EMAIL_DRIVER: 'outbox', STORY_PROVIDER: 'local', STORAGE_DRIVER: 'local', AUTH_DRIVER: 'local',
};
const ctx = createContext(readConfig(env));
await migrate(ctx.sql);
const children = new Set<ChildProcess>();
const launch = (args: string[], cwd: string, extra: Record<string, string> = {}) => {
  const child = spawn(process.execPath, args, { cwd: path.join(root, cwd), env: { ...env, ...extra }, stdio: ['ignore', 'ignore', 'inherit'] });
  children.add(child);
  return child;
};
const worker = (extra?: Record<string, string>) => launch(['--import', 'tsx', 'src/main.ts'], 'apps/worker', extra);
const until = async <T>(what: string, seconds: number, get: () => Promise<T | null | undefined | false>): Promise<T> => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const value = await get().catch(() => null);
    if (value) return value;
  }
  throw new Error(`Timed out: ${what}`);
};
const one = async <T>(query: Promise<T[]>) => (await query)[0]!;

launch(['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], 'apps/web');
let hands = worker();
await until('web server', 60, async () => (await fetch(`${BASE}/api/health`)).ok);
const chrome = '/usr/bin/google-chrome';
const browser: Browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});

/* ---------- people ---------- */
const signIn = async (page: Page, email: string) => {
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel(/Enter the code/).fill((await page.getByTestId('demo-code').textContent())!);
  await page.getByRole('button', { name: 'Continue' }).click();
};
const accessible = async (page: Page, where: string) => {
  // A color sampled halfway through a fade is not one anybody reads.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  must(violations.length === 0, `${where} breaks accessibility rules: ${violations.map((v) => v.id).join(', ')}`);
};
const files = (await readdir(PHOTOS)).sort();
const phone = () => browser.newContext({ ...devices['Pixel 7'] });

async function makeFilm(context: BrowserContext, email: string) {
  const page = await context.newPage();
  await page.goto(`${BASE}/?ref=drill`);
  await page.getByTestId('first-photo').setInputFiles(path.join(PHOTOS, files[0]!));
  await page.getByLabel('What you call them').fill('Mamá');
  await page.getByLabel('A little thing they always do').fill('save me the corner piece of cake');
  must((await page.getByTestId('first-line').textContent())?.trim() === 'Mamá, you always save me the corner piece of cake', 'the landing frame shows the typed line');
  await page.getByRole('button', { name: 'Make this film' }).click();
  await page.getByLabel(/Who is it from/).fill('Dani');
  await page.getByRole('button', { name: 'Next: choose photos' }).click();
  await page.getByText('1 chosen').waitFor();
  await page.getByTestId('local-files').setInputFiles(files.slice(1, 8).map((f) => path.join(PHOTOS, f)));
  await page.getByLabel(/I have permission/).check();
  await page.getByRole('button', { name: 'Upload and continue' }).click();
  await signIn(page, email);
  await page.waitForURL(/\/films\/[0-9a-f-]{36}/);
  await until('photos ready', 120, async () => (await page.getByRole('button', { name: /^Adjust photo/, disabled: false }).count()) === 8);
  await page.getByRole('button', { name: 'Move photo 2 earlier' }).click();
  await page.getByRole('button', { name: 'Next: your memories' }).click();
  must((await page.locator('#answer').inputValue()) === 'You always save me the corner piece of cake.', 'the landing line became the first answer');
  await page.getByRole('button', { name: 'Next question' }).click();
  for (const text of ['My car broke down after a late shift. You came in your pajamas with a thermos of coffee.', 'I put out one more plate at my own table now.', 'Happy birthday, Mamá. Love, Dani.']) {
    await page.locator('#answer').fill(text);
    await page.getByRole('button', { name: /^Next/ }).click();
  }
  await page.getByRole('button', { name: 'Use my own words' }).click();
  await page.getByRole('article', { name: 'Opening' }).waitFor();
  await page.getByLabel(/^Theo/).check();
  await page.getByLabel(/^Sunday Table/).check();
  await page.getByRole('button', { name: /I have read every word/ }).click();
  await page.getByTestId('theater').waitFor({ timeout: 180_000 });
  return page;
}

/** Pays, then loses the browser before it can hear that the payment worked. */
async function payAndVanish(context: BrowserContext, page: Page) {
  const offer = await page.getByTestId('offer').innerText();
  must(offer.includes('$10') && offer.includes('not a subscription'), 'the price is shown before paying');
  await page.getByRole('button', { name: 'Pay $10 for this film' }).click();
  await page.getByRole('button', { name: 'Pretend to pay' }).waitFor();
  const gone = new Promise<void>((resolve) => {
    void page.route('**/api/demo-checkout/**', async (route) => { await route.fetch(); await context.close(); resolve(); });
  });
  await page.getByRole('button', { name: 'Pretend to pay' }).click().catch(() => undefined);
  await gone;
}

type OrderRow = { id: string; reference: string; payment_id: string; checkout_session_id: string; payment_state: string; amount_cents: number; refunded_cents: number };
const orderFor = (email: string) => one(ctx.sql<OrderRow[]>`select o.* from orders o join users u on u.id = o.owner_id where u.email = ${email}`);

async function inspect(file: string, manifest: Manifest) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString()) as {
    streams: { codec_name: string; width?: number; height?: number; nb_frames?: string; channels?: number }[]; format: { duration: string; tags?: Record<string, string> };
  };
  const video = probe.streams.find((s) => s.width)!;
  const audio = probe.streams.find((s) => s.channels)!;
  const level = (from: number, seconds: number) => Number(/mean_volume: (-?[\d.]+|-inf)/.exec(execFileSync('bash', ['-c', `ffmpeg -hide_banner -nostats -ss ${from} -t ${seconds} -i '${file}' -vn -af volumedetect -f null - 2>&1`]).toString())?.[1] ?? '-inf');
  // Each photo's midpoint must look like the photo that was put there, in the buyer's order.
  const ids = manifest.scenes.flatMap((s) => s.photos.map((p) => ({ p, at: (p.from + p.duration / 2) / manifest.fps })));
  const sources = new Map<string, Buffer>();
  const small = (img: ReturnType<typeof sharp>) => img.resize(24, 24, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const [{ project_id }] = (await ctx.sql<{ project_id: string }[]>`select project_id from assets where id = ${ids[0]!.p.assetId}`) as unknown as [{ project_id: string }];
  for (const { p } of ids) sources.set(p.assetId, await small(sharp(path.join(dataDir, 'storage', 'projects', project_id, 'photos', p.assetId, 'display.jpg'))));
  let right = 0;
  for (const { p, at } of ids) {
    const shot = path.join(dataDir, 'frame.png');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-update', '1', shot]);
    const ratio = Math.min((1920 * 0.95) / p.width, (1080 * 0.93) / p.height);
    const w = Math.round(p.width * ratio * 0.96), h = Math.round(p.height * ratio * 0.96);
    const seen = await small(sharp(await sharp(shot).extract({ left: Math.round((1920 - w) / 2), top: Math.round((1080 - h) / 2), width: w, height: h }).toBuffer()));
    // Captions darken the bottom, so compare the top 60% only.
    const distance = (b: Buffer) => { let d = 0; for (let i = 0; i < 24 * 14 * 3; i++) d += Math.abs(seen[i]! - b[i]!); return d; };
    const best = [...sources].sort((a, b) => distance(a[1]) - distance(b[1]))[0]![0];
    if (best === p.assetId) right++;
  }
  await mkdir(OUT, { recursive: true });
  const length = Number(probe.format.duration);
  for (const [label, at] of [['1-title', 2], ['2-opening', manifest.scenes.find((s) => s.id === 'opening')!.from / 30 + 2.5], ['3-middle', length / 2], ['4-last-line', length - 1.5]] as const)
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=960:-1', '-q:v', '5', '-update', '1', path.join(OUT, `film-${label}.jpg`)]);
  return {
    video: `${video.codec_name} ${video.width}x${video.height}`, audio: audio.codec_name, seconds: length, expectedSeconds: manifest.durationInFrames / manifest.fps, photosInOrder: `${right}/${ids.length}`,
    narrationLevels: manifest.narration.map((n) => level(n.from / manifest.fps, n.duration / manifest.fps)), voice: manifest.speech?.voice, music: manifest.music?.track, comment: probe.format.tags?.comment,
  };
}

try {
  /* ---------- order one: everything goes wrong, and it still arrives once ---------- */
  const buyer = 'buyer@example.com';
  const first = await phone();
  await payAndVanish(first, await makeFilm(first, buyer));
  const order = await until('order recorded', 10, async () => { const o = await orderFor(buyer); return o.payment_state === 'paid' && o; });
  note('1-2. Paid on a phone, browser closed before the reply', { order: short(order.id), payment: short(order.payment_id), cents: order.amount_cents, state: order.payment_state });

  const demo = ctx.payments as DemoPayments;
  const event = { id: order.checkout_session_id, status: 'complete', payment_status: 'paid', payment_intent: order.payment_id, amount_total: 1000, currency: 'usd', client_reference_id: order.id };
  const replies: number[] = [];
  for (const id of ['evt_drill_repeat', 'evt_drill_repeat', 'evt_drill_other']) {
    const { raw, signature } = demo.sign('checkout.session.completed', event, id);
    replies.push((await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': signature }, body: raw })).status);
  }
  const forged = (await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=bad' }, body: '{}' })).status;
  const counts = () => one(ctx.sql<{ orders: number; exports: number; jobs: number }[]>`select (select count(*)::int from orders) as orders, (select count(*)::int from exports) as exports, (select count(*)::int from jobs where type = 'render_export') as jobs`);
  note('3a. The payment notice repeated three times, plus a forged one', { replies, forged, ...(await counts()) });
  must(replies.every((r) => r === 200) && forged === 400 && (await counts()).jobs === 1, 'one order, one film, one job');

  await until('render under way', 120, async () => (await ctx.sql`select 1 from exports where state = 'rendering'`).length);
  await sleep(8000);
  hands.kill('SIGKILL');
  const killedAt = Date.now();
  // The outbox becomes a file, so every email fails until it is put back.
  const outbox = path.join(dataDir, 'outbox');
  await rename(outbox, `${outbox}.kept`);
  await writeFile(outbox, '');
  hands = worker();
  note('3b. Worker killed eight seconds into the render, and mail made to fail', { restarted: true });

  await until('film ready', 900, async () => (await ctx.sql`select 1 from exports where state = 'ready'`).length);
  const job = await one(ctx.sql<{ attempts: number }[]>`select attempts from jobs where type = 'render_export'`);
  note('3c. Finished by the second worker', { attempts: job.attempts, secondsAfterKill: Math.round((Date.now() - killedAt) / 1000), ...(await counts()) });
  must(job.attempts === 2 && (await counts()).exports === 1, 'finished once, on the second try');

  await until('first mail failure', 60, async () => (await ctx.sql`select 1 from jobs where type = 'send_email' and attempts > 0 and state = 'queued' and last_error_code is not null`).length);
  await rm(outbox);
  await rename(`${outbox}.kept`, outbox);
  const mail = async () => Promise.all((await readdir(outbox)).map(async (f) => JSON.parse(await readFile(path.join(outbox, f), 'utf8')) as { to: string; subject: string; text: string }));
  note('4a. Mail failed, and the film stayed available', { state: (await one(ctx.sql<{ state: string }[]>`select state from exports`)).state });

  /* ---------- a different device, later ---------- */
  const laptop = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await laptop.newPage();
  await page.goto(`${BASE}/account`);
  await signIn(page, buyer);
  await page.getByRole('link', { name: `Order ${order.reference}` }).click();
  await page.getByRole('heading', { name: 'Your film is ready' }).waitFor();
  await mkdir(OUT, { recursive: true });
  await accessible(page, 'a finished order');
  await page.screenshot({ path: path.join(OUT, 'order-ready.jpg'), type: 'jpeg', quality: 60, fullPage: true });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').click()]);
  const file = path.join(dataDir, 'download.mp4');
  await download.saveAs(file);
  const { manifest } = await one(ctx.sql<{ manifest: Manifest }[]>`select r.manifest from orders o join revisions r on r.id = o.revision_id where o.id = ${order.id}`);
  const seen = await inspect(file, manifest);
  note('5a. Downloaded from a fresh device and inspected', seen);
  must(seen.video === 'h264 1920x1080' && seen.audio === 'aac' && Math.abs(seen.seconds - seen.expectedSeconds) < 0.2, 'format and length');
  must(seen.photosInOrder === `${manifest.scenes.flatMap((s) => s.photos).length}/${manifest.scenes.flatMap((s) => s.photos).length}`, 'photos in the bought order');
  must(manifest.speech?.demo || seen.narrationLevels.every((l) => l > -35), 'narration can be heard in every line');
  must(manifest.dedication.text === 'Happy birthday, Mamá. Love, Dani.', 'the last line is word for word');

  const other = await browser.newContext();
  const stranger = await other.newPage();
  await stranger.goto(`${BASE}/signin`);
  await signIn(stranger, 'stranger@example.com');
  await stranger.waitForURL(/\/films$/);
  const denied = {
    page: (await stranger.goto(`${BASE}/orders/${order.id}`))!.status(),
    operatorPage: (await stranger.goto(`${BASE}/operator`))!.status(),
    api: (await other.request.get(`${BASE}/api/orders/${order.id}`)).status(),
    download: (await other.request.get(`${BASE}/api/orders/${order.id}/download`, { maxRedirects: 0 })).status(),
    signedOut: (await fetch(`${BASE}/api/orders/${order.id}/download`, { redirect: 'manual' })).status,
  };
  note('5b. Someone else cannot open it', denied);
  must(denied.page === 404 && denied.api === 404 && denied.download === 404 && denied.signedOut === 401, 'strangers are refused');

  const subjects = await until('mail delivered', 180, async () => { const s = (await mail()).filter((m) => m.to === buyer && !/code/.test(m.subject)).map((m) => m.subject); return s.length >= 2 && s; });
  note('4b. Mail went out once it worked again', subjects.sort());
  must(subjects.length === 2, 'one receipt and one delivery email');
  const findings = await reconcile(ctx, { files: true });
  const books = await one(ctx.sql<Record<string, number>[]>`select count(*)::int as orders, sum(amount_cents)::int as took, sum(refunded_cents)::int as returned from orders`);
  note('6. Reconciled with the payment record, jobs and files', { findings: findings.length, ...books, processor: await demo.payment(order.payment_id) });
  must(findings.length === 0 && books.took === 1000, 'the books agree');

  /* ---------- order two: it can never be made ---------- */
  const second = 'second@example.com';
  const context = await phone();
  const film = await makeFilm(context, second);
  hands.kill('SIGTERM');
  await new Promise((r) => hands.once('exit', r));
  hands = worker({ REMOTION_BROWSER_EXECUTABLE: '/bin/false' });
  await payAndVanish(context, film);
  await until('gave up', 400, async () => (await ctx.sql`select 1 from exports where state = 'failed'`).length);
  const broken = await orderFor(second);
  const tries = await one(ctx.sql<{ attempts: number; state: string }[]>`select attempts, state from jobs where type = 'render_export' order by created_at desc limit 1`);
  note('7a. A film that can never be made stops after three tries', { order: short(broken.id), ...tries, payment: broken.payment_state });
  must(tries.attempts === 3 && tries.state === 'failed', 'retries are bounded');

  const back = await phone();
  const again = await back.newPage();
  await again.goto(`${BASE}/orders/${broken.id}`);
  await signIn(again, second);
  await again.getByRole('heading', { name: 'We hit a problem' }).waitFor();
  await again.getByLabel('What is it about?').selectOption('late');
  await again.getByLabel(/What happened/).fill('Her party is tomorrow.');
  await again.getByRole('button', { name: 'Send' }).click();
  await again.getByTestId('case').waitFor();
  await accessible(again, 'a failed order');
  await again.screenshot({ path: path.join(OUT, 'order-failed.jpg'), type: 'jpeg', quality: 60, fullPage: true });

  const { key } = await enrollOperator(ctx, 'operator@example.com');
  const bits = [...key].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const op = await desk.newPage();
  await op.goto(`${BASE}/operator`);
  await signIn(op, 'operator@example.com');
  await op.getByLabel('Code from your authenticator app').waitFor();
  const refused = (await desk.request.post(`${BASE}/api/operator/orders/${broken.id}`, { data: { action: 'refund', seen: 0 }, headers: { origin: BASE } })).status();
  await op.getByLabel('Code from your authenticator app').fill(totp(Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))), Math.floor(Date.now() / 30_000)));
  await op.getByRole('button', { name: 'Open orders' }).click();
  await op.getByRole('heading', { name: 'Messages' }).waitFor();
  await op.getByRole('cell', { name: broken.reference }).waitFor();
  const text = await op.locator('main').innerText();
  await accessible(op, 'the operator page');
  await op.screenshot({ path: path.join(OUT, 'operator.jpg'), type: 'jpeg', quality: 60, fullPage: true });
  note('7b. The buyer sees what happened, and the operator sees the order', { refundWithoutCode: refused, caseShown: text.includes('Her party is tomorrow.'), showsFamilyContent: /Mamá|pajamas|corner piece/.test(text) });
  must(refused === 403 && text.includes('Her party is tomorrow.') && !/Mamá|pajamas|corner piece/.test(text), 'operator view');

  // Controlled time: the promised 24 hours have passed.
  await ctx.sql`update orders set due_at = now() - interval '1 second' where id = ${broken.id}`;
  await runMaintenance(ctx);
  await again.reload();
  await again.getByRole('heading', { name: 'This order was refunded' }).waitFor();
  const settled = await orderFor(second);
  const after = await reconcile(ctx, { files: true });
  const total = await one(ctx.sql<Record<string, number>[]>`select count(*)::int as orders, sum(amount_cents)::int as took, sum(refunded_cents)::int as returned from orders`);
  note('7c. Refunded by itself after 24 hours, and the books balance', { state: settled.payment_state, returned: settled.refunded_cents, processor: await demo.payment(settled.payment_id), totals: total, findings: after.length });
  must(settled.payment_state === 'refunded' && total.took === 2000 && total.returned === 1000 && after.length === 0, 'one sale kept, one returned');
  console.log('\nThe drill passed.');
  await writeFile(path.join(OUT, 'timeline.json'), `${JSON.stringify({ ranAt: new Date(started).toISOString(), payments: 'built-in stand-in, not Stripe', steps: record }, null, 2)}\n`);
} finally {
  await browser.close();
  for (const c of children) c.kill('SIGKILL');
  await ctx.sql.end({ timeout: 2 });
  await admin.unsafe(`drop database ${name} with (force)`);
  await admin.end();
  await rm(dataDir, { recursive: true, force: true });
}
process.exit(0);
