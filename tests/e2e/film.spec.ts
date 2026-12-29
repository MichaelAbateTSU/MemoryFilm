import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const PHOTOS = path.resolve('tests/fixtures/rosa/photos');
const files = readdirSync(PHOTOS).sort().slice(0, 8).map((f) => path.join(PHOTOS, f));
const SHOTS = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const step = (page: Page, name: string) => page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name }).click();

async function start(page: Page, email: string, uploads: string[]) {
  await page.goto('/create');
  await page.getByLabel('What do you call them?').fill('Mom');
  await page.getByLabel('Who is it from?').fill('Dani');
  await page.getByRole('button', { name: 'Next: choose photos' }).click();
  await page.getByTestId('local-files').setInputFiles(uploads);
  await expect(page.getByText(`${uploads.length} chosen`)).toBeVisible();
  await page.getByLabel(/I have permission/).check();
  await shot(page, `${test.info().project.name}-create`);
  await page.getByRole('button', { name: 'Upload and continue' }).click();
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel(/Enter the code/).fill((await page.getByTestId('demo-code').textContent())!);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/films\/[0-9a-f-]{36}/);
}
async function answer(page: Page) {
  for (const text of ['You always put an extra plate on the table, just in case.', 'My car broke down after a late shift. You came in your pajamas with a thermos of coffee.', 'I put out one more plate at my own table now.', 'Happy birthday, Mom. Love, Dani.']) {
    await page.locator('#answer').fill(text);
    await page.getByRole('button', { name: /^Next/ }).click();
  }
}

test('from photos to a finished, corrected film', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`); });

  await start(page, `e2e-${Date.now()}@example.com`, files);
  await expect(page.getByTestId('photo-tile')).toHaveCount(8);
  await expect(page.getByRole('button', { name: /^Adjust photo/, disabled: false })).toHaveCount(8, { timeout: 90_000 });
  await page.getByRole('button', { name: 'Move photo 2 earlier' }).click();
  await expect(page.getByRole('button', { name: /Adjust photo 1, 02-the-extra-plate/ })).toBeVisible();
  await page.getByRole('button', { name: /Adjust photo 2/ }).click();
  await page.getByLabel('Use as the cover').check();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('photo-tile').nth(1)).toContainText('Cover');
  await page.getByRole('button', { name: /Adjust photo 3/ }).click();
  await page.getByLabel('Fill the screen').check();
  await shot(page, 'photo-dialog');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await shot(page, 'photos');

  await page.getByRole('button', { name: 'Next: your memories' }).click();
  await shot(page, 'memories');
  await answer(page);
  await page.getByRole('button', { name: 'Use my own words' }).click();
  await expect(page.getByRole('article', { name: 'Opening' }).getByRole('textbox')).toHaveValue(/extra plate/);
  await expect(page.getByText('From your answer:').first()).toBeVisible();
  await shot(page, 'words');
  await page.getByRole('button', { name: /I have read every word/ }).click();
  await expect(page.getByTestId('theater')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Opening', exact: true }).click();
  await page.waitForTimeout(3500);
  await shot(page, 'preview');

  await page.getByRole('button', { name: 'Pay $10 for this film' }).click();
  await page.getByRole('button', { name: 'Pretend to pay' }).click();
  await expect(page.getByTestId('order-state')).toHaveAttribute('data-state', /queued|rendering/);
  await page.waitForTimeout(2500);
  await shot(page, 'order-making');
  await expect(page.getByTestId('order-state')).toHaveAttribute('data-state', 'ready', { timeout: 10 * 60_000 });
  await shot(page, 'order-ready');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').click()]);
  expect(download.suggestedFilename()).toMatch(/^memoryfilm-MF-[0-9A-Z]{8}\.mp4$/);
  const file = await download.path();
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', file]).toString();
  expect(probe).toContain('h264,1920,1080');
  expect(probe).toContain('aac');

  await page.getByRole('link', { name: 'Correct my film' }).click();
  await page.getByLabel('Last line, word for word').fill('Happy birthday, Mama. Love, Dani.');
  await page.getByRole('button', { name: /I have read every word/ }).click();
  await expect(page.getByRole('button', { name: 'Send this correction' })).toBeEnabled({ timeout: 120_000 });
  await shot(page, 'correction');
  await page.getByRole('button', { name: 'Send this correction' }).click();
  await expect(page.getByRole('heading', { name: 'Your correction is being made' })).toBeVisible();
  await expect(page.getByText('Download your first film')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a phone can reach the preview, and nothing scrolls sideways @phone', async ({ page }) => {
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.goto('/');
  await fits();
  await expect(page.getByRole('button', { name: 'Make this film' })).toBeInViewport();
  await expect(page.getByText('$10 to keep').filter({ visible: true })).toBeInViewport();
  await shot(page, 'phone-landing');
  await start(page, `phone-${Date.now()}@example.com`, files);
  await expect(page.getByRole('button', { name: /^Adjust photo/, disabled: false })).toHaveCount(8, { timeout: 90_000 });
  await fits();
  await shot(page, `${test.info().project.name}-photos`);
  await step(page, 'Memories');
  await answer(page);
  await page.getByRole('button', { name: 'Use my own words' }).click();
  await expect(page.getByRole('article', { name: 'Opening' })).toBeVisible();
  await fits();
  await shot(page, `${test.info().project.name}-words`);
  await page.getByLabel(/No voice/).check();
  await page.getByRole('button', { name: /I have read every word/ }).click();
  await expect(page.getByTestId('theater')).toBeVisible({ timeout: 120_000 });
  await fits();
  await shot(page, `${test.info().project.name}-preview`);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete this film' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page).toHaveURL(/\/films$/);
  await expect(page.getByText('Nothing here yet')).toBeVisible();
});
