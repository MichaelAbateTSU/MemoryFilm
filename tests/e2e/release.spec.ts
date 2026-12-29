import { readdirSync } from 'node:fs';
import path from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const PHOTOS = path.resolve('tests/fixtures/rosa/photos');
const files = readdirSync(PHOTOS).sort().slice(0, 8).map((f) => path.join(PHOTOS, f));
const PUBLIC = ['/', '/create', '/signin', '/help', '/privacy', '/terms', '/nothing-here'];
const WIDTHS = [320, 360, 375, 390, 393, 412, 430, 768, 820, 1024, 1280, 1366, 1440, 1536, 1920, 2560];

const overflow = (page: Page) => page.evaluate(() => {
  const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  // Text cut off by its own box is as bad as a page that scrolls sideways.
  const cut = [...document.querySelectorAll('h1, h2, h3, p, a, button, label, li, dd, dt')].filter((e) => {
    const s = getComputedStyle(e);
    return s.overflowX === 'visible' && s.clipPath === 'none' && !e.closest('.sr-only, dialog:not([open]), [data-testid="theater"], table') && e.getBoundingClientRect().right > innerWidth + 1;
  }).map((e) => e.textContent?.slice(0, 40));
  return { wide, cut };
});
async function accessible(page: Page, where: string) {
  // A color sampled halfway through a fade is not one anybody reads.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}
async function signIn(page: Page, email: string) {
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel(/Enter the code/).fill((await page.getByTestId('demo-code').textContent())!);
  await page.getByRole('button', { name: 'Continue' }).click();
}
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`); });
  return errors;
};

test('a visitor’s first photo and line become their film, up to the payment page @engines', async ({ page, browserName }) => {
  const errors = watch(page);
  await page.goto('/?ref=spec');
  await page.getByTestId('first-photo').setInputFiles(files[0]!);
  await expect(page.getByAltText('Your photo')).toBeVisible();
  await page.getByLabel('What you call them').fill('Siobhán');
  await page.getByLabel('A little thing they always do').fill('hum when you cook!');
  await expect(page.getByTestId('first-line')).toHaveText('Siobhán, you always hum when you cook');
  await page.getByRole('button', { name: 'Make this film' }).click();
  await expect(page.getByTestId('kept-line')).toHaveText('You always hum when you cook.');
  await expect(page.getByLabel('What do you call them?')).toHaveValue('Siobhán');
  await page.reload();
  await expect(page.getByTestId('kept-line')).toBeVisible();
  await page.getByRole('button', { name: 'Next: choose photos' }).click();
  await page.getByTestId('local-files').setInputFiles(files);
  await page.getByLabel(/I have permission/).check();
  await page.getByRole('button', { name: 'Upload and continue' }).click();
  await signIn(page, `engine-${browserName}-${Date.now()}@example.com`);
  await expect(page.getByRole('button', { name: /^Adjust photo/, disabled: false })).toHaveCount(8, { timeout: 90_000 });
  await page.getByRole('button', { name: 'Next: your memories' }).click();
  await expect(page.locator('#answer')).toHaveValue('You always hum when you cook.');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /^(Next question|Skip this one)$/ }).first().click();
  await page.locator('#answer').fill('Happy birthday, Siobhán.');
  await page.getByRole('button', { name: 'Next: the words' }).click();
  await page.getByRole('button', { name: 'Use my own words' }).click();
  await page.getByLabel(/No voice/).check();
  await page.getByRole('button', { name: /I have read every word/ }).click();
  await expect(page.getByTestId('theater')).toBeVisible({ timeout: 120_000 });
  expect(await overflow(page)).toEqual({ wide: 0, cut: [] });
  await page.getByRole('button', { name: 'Pay $10 for this film' }).click();
  await expect(page.getByRole('heading', { name: 'Demo checkout' })).toBeVisible();
  await expect(page.getByText('$10.00')).toBeVisible();
  // Changing your mind costs nothing and loses nothing.
  await page.getByRole('button', { name: 'Go back without paying' }).click();
  await expect(page.getByRole('button', { name: 'Pay $10 for this film' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('no public page scrolls sideways or cuts words off at any width @engines', async ({ page, isMobile }) => {
  test.skip(isMobile && test.info().project.name === 'phone', 'widths are swept elsewhere');
  for (const route of PUBLIC) {
    await page.goto(route);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      expect(await overflow(page), `${route} at ${width}`).toEqual({ wide: 0, cut: [] });
    }
  }
  // Landscape phone, and text at twice the size.
  for (const route of PUBLIC) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(route);
    expect(await overflow(page), `${route} landscape`).toEqual({ wide: 0, cut: [] });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    expect((await overflow(page)).wide, `${route} at 200% text`).toBe(0);
  }
});

test('every screen passes the automated accessibility rules', async ({ page }) => {
  for (const route of PUBLIC) {
    await page.goto(route);
    await accessible(page, route);
  }
  await page.goto('/create');
  await page.getByLabel('What do you call them?').fill('A name that is as long as the form allows, sixty characters!');
  await page.getByRole('button', { name: 'Next: choose photos' }).click();
  await page.getByTestId('local-files').setInputFiles([...files, path.resolve('package.json')]);
  await expect(page.getByText(/not a JPEG/)).toBeVisible();
  await accessible(page, 'create, photos');
  await page.getByLabel(/I have permission/).check();
  await page.getByRole('button', { name: 'Upload and continue' }).click();
  await accessible(page, 'create, email');
  await page.getByLabel('Your email').fill(`axe-${Date.now()}@example.com`);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  const code = (await page.getByTestId('demo-code').textContent())!;
  await page.getByLabel(/Enter the code/).fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('That code did not work.')).toBeVisible();
  await accessible(page, 'create, wrong code');
  await page.getByLabel(/Enter the code/).fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: /^Adjust photo/, disabled: false })).toHaveCount(8, { timeout: 90_000 });
  await accessible(page, 'photos');
  const opener = page.getByRole('button', { name: /^Adjust photo 1,/ });
  await opener.click();
  await page.getByLabel('Fill the screen').check();
  await accessible(page, 'photo dialog');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  const steps = page.getByRole('navigation', { name: 'Steps' });
  await steps.getByRole('button', { name: 'Memories' }).click();
  await page.locator('#answer').fill('You always wave until the car is gone.');
  await accessible(page, 'memories');
  await steps.getByRole('button', { name: 'Words' }).click();
  await page.getByRole('button', { name: 'Use my own words' }).click();
  await accessible(page, 'words');
  await steps.getByRole('button', { name: 'Film' }).click();
  await accessible(page, 'film, empty');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of ['Photos', 'Memories', 'Words', 'Film']) {
      await steps.getByRole('button', { name }).click();
      expect(await overflow(page), `${name} at ${width}`).toEqual({ wide: 0, cut: [] });
    }
  }
  await page.goto('/films');
  await accessible(page, 'films');
  await page.goto('/account');
  await accessible(page, 'account');
  await page.getByRole('button', { name: 'Close my account' }).click();
  await accessible(page, 'close account');
});

test('a film can be bought with the keyboard alone', async ({ page }) => {
  /** Presses Tab until the wanted control has focus, as a person would. */
  const reach = async (name: RegExp) => {
    for (let i = 0; i < 90; i++) {
      await page.keyboard.press('Tab');
      const found = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        const labels = e && 'labels' in e ? [...((e as HTMLInputElement).labels ?? [])].map((l) => l.innerText).join(' ') : '';
        return `${e?.getAttribute('aria-label') ?? ''} ${labels} ${e?.innerText ?? ''}`;
      });
      if (name.test(found)) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  await page.goto('/create');
  await reach(/What do you call them/);
  await page.keyboard.type('Dad');
  await page.keyboard.press('Enter');
  await reach(/Choose photos/);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await chooser.setFiles(files);
  await reach(/I have permission/);
  await page.keyboard.press('Space');
  await reach(/Upload and continue/);
  await page.keyboard.press('Enter');
  await reach(/Your email/);
  await page.keyboard.type(`keys-${Date.now()}@example.com`);
  await reach(/I am 18 or older/);
  await page.keyboard.press('Space');
  await reach(/Email me a code/);
  await page.keyboard.press('Enter');
  const code = (await page.getByTestId('demo-code').textContent())!;
  await expect(page.getByLabel(/Enter the code/)).toBeFocused();
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Adjust photo/, disabled: false })).toHaveCount(8, { timeout: 90_000 });
  await reach(/Next: your memories/);
  await page.keyboard.press('Enter');
  for (const [text, next] of [['You always check the tires twice.', /Next question/], ['', /Skip this one/], ['', /Skip this one/], ['Love you, Dad.', /Next: the words/]] as const) {
    await reach(/little thing|one day|differently|last line say/);
    await page.keyboard.type(text);
    await reach(next);
    await page.keyboard.press('Enter');
  }
  await reach(/Use my own words/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('article', { name: 'Opening' })).toBeVisible();
  await reach(/June/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel(/No voice/)).toBeChecked();
  await reach(/I have read every word/);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('theater')).toBeVisible({ timeout: 120_000 });
  await reach(/Pay \$10 for this film/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Demo checkout' })).toBeVisible();
  await reach(/Pretend to pay/);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('order-state')).toHaveAttribute('data-state', /queued|rendering/);
  await reach(/What is it about/);
});

test.describe('inside a social app', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0' });
  test('people are told how to get to a real browser', async ({ page }) => {
    await page.goto('/create');
    await page.getByLabel('What do you call them?').fill('Mom');
    await page.getByRole('button', { name: 'Next: choose photos' }).click();
    await expect(page.getByText('You are inside Instagram.')).toBeVisible();
    await accessible(page, 'in-app notice');
  });
});

test('pages carry their security headers, and scripts need a nonce', async ({ page, request }) => {
  const first = (await request.get('/')).headers();
  const second = (await request.get('/')).headers();
  expect(first['content-security-policy']).toMatch(/script-src 'self' 'nonce-[\w+/=]+' 'strict-dynamic';/);
  expect(first['content-security-policy']).not.toBe(second['content-security-policy']);
  expect(first).toMatchObject({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'strict-transport-security': 'max-age=31536000' });
  await page.goto('/');
  // An injected script without the nonce must not run.
  await page.evaluate(() => { const s = document.createElement('div'); s.innerHTML = '<img src=x onerror="window.hacked=1">'; document.body.append(s); });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
  const cross = await request.post('/api/auth/signout-all', { headers: { origin: 'https://evil.example' } });
  expect(cross.status()).toBe(403);
});
