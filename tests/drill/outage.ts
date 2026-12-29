/**
 * Takes things away while people use the production build, one at a time: the network, the storage folder and the
 * database. Each time the customer must see what happened, lose nothing and be able to carry on. `pnpm drill:outage`
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, devices } from '@playwright/test';
import { connect } from '@memoryfilm/db';
import { getPreview, projectView } from '@memoryfilm/services';
import { readyFilm, signIn as person, startContext } from '../integration/harness.ts';
import { requestCode, verifyCode } from '@memoryfilm/services';

const PORT = 3300;
const BASE = `http://localhost:${PORT}`;
const secret = 'outage-drill-secret-outage-drill-secret';
const env = await startContext({}, { APP_SECRET: secret, APP_URL: BASE });
const { ctx, dataDir } = env;
const name = new URL(ctx.config.DATABASE_URL).pathname.slice(1);
const web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
  cwd: 'apps/web', stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', ALLOW_DEMO_PROVIDERS: '1', DATABASE_URL: ctx.config.DATABASE_URL, DATA_DIR: dataDir, APP_SECRET: secret, APP_URL: BASE },
});
const chrome = '/usr/bin/google-chrome';
const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
const steps: { check: string; result: unknown }[] = [];
const note = (check: string, result: unknown) => { steps.push({ check, result }); console.log(check, JSON.stringify(result)); };
const must = (ok: unknown, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); };
try {
  for (let i = 0; i < 60 && !(await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)); i++) await sleep(500);
  const user = await person(ctx, 'outage@example.com');
  const film = await readyFilm(ctx, user);
  const { demoCode } = await requestCode(ctx, user.email, 'x');
  const { token } = await verifyCode(ctx, user.email, demoCode!, 'x');
  const context = await browser.newContext(devices['Pixel 7']);
  await context.addCookies([{ name: 'mf_session', value: token, url: BASE }]);
  const page = await context.newPage();
  await page.goto(`${BASE}/films/${film.id}?step=words`);
  const line = page.getByLabel('Last line, word for word');
  const state = page.getByTestId('save-state');

  await context.setOffline(true);
  await line.fill('Typed on a train.');
  await state.getByText('Not saved. Trying again…').waitFor({ timeout: 15_000 });
  await context.setOffline(false);
  await state.getByText('Saved', { exact: true }).waitFor({ timeout: 30_000 });
  must((await projectView(ctx, user, film.id)).draft.dedication === 'Typed on a train.', 'offline words are saved later');
  note('No network while typing', { shown: 'Not saved. Trying again…', savedAfterward: true });

  // Refuse new connections and drop the ones that are open.
  const admin = connect(process.env.TEST_DATABASE_URL ?? 'postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm', { max: 1 });
  await admin.unsafe(`alter database ${name} allow_connections false`);
  await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${name}`;
  await line.fill('Typed while the database was gone.');
  await state.getByText('Not saved. Trying again…').waitFor({ timeout: 40_000 });
  const visitor = await browser.newPage();
  const home = await visitor.goto(BASE);
  const down = {
    health: (await fetch(`${BASE}/api/health`)).status,
    homePageForNewVisitors: home!.status(),
    orderRequest: await fetch(`${BASE}/api/projects/${film.id}/status`, { headers: { cookie: `mf_session=${token}` } }).then(async (r) => ({ status: r.status, leaksDetails: /postgres|ECONN|select |stack/i.test(await r.text()) })),
  };
  const broken = await context.newPage();
  await broken.goto(`${BASE}/account`);
  const words = await broken.locator('body').innerText();
  must(words.includes('Something went wrong') && words.includes('Try again'), 'a failed page explains itself');
  await admin.unsafe(`alter database ${name} allow_connections true`);
  await state.getByText('Saved', { exact: true }).waitFor({ timeout: 60_000 });
  must((await projectView(ctx, user, film.id)).draft.dedication === 'Typed while the database was gone.', 'words typed during the outage are saved');
  note('No database', { ...down, accountPage: 'Something went wrong, with a way to retry', savedAfterward: true, healthAfterward: (await fetch(`${BASE}/api/health`)).status });
  must(down.health === 503 && down.homePageForNewVisitors === 200 && !down.orderRequest.leaksDetails, 'the outage is visible to monitoring, not to new visitors, and leaks nothing');
  await admin.end();

  const store = path.join(dataDir, 'storage');
  const preview = await getPreview(ctx, user, film.id);
  const picture = BASE + Object.values(preview.urls.photos)[0]!.image;
  await rename(store, `${store}.gone`);
  const missing = (await fetch(picture)).status;
  await rename(`${store}.gone`, store);
  note('No storage', { picture: missing, pictureAfterward: (await fetch(picture)).status, files: (await readdir(store)).length > 0 });
  must(missing === 404 && (await fetch(picture)).status === 200, 'pictures come back');

  await mkdir('docs/release/drill', { recursive: true });
  await writeFile('docs/release/drill/outage.json', `${JSON.stringify({ ranAt: new Date().toISOString(), steps }, null, 2)}\n`);
  console.log('The outage drill passed.');
} finally {
  await browser.close();
  web.kill('SIGKILL');
  await env.stop();
}
process.exit(0);
