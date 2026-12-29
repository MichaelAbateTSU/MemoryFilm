import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorage, createSpeech, openToken, readConfig, sealToken } from '@memoryfilm/services';

const live = {
  NODE_ENV: 'production', APP_URL: 'https://film.example', APP_SECRET: 'x'.repeat(40), DATABASE_URL: 'postgres://db/x',
  STRIPE_SECRET_KEY: 'k', STRIPE_WEBHOOK_SECRET: 'w', SMTP_URL: 'smtp://mail', GOOGLE_TTS_API_KEY: 'g', TRUSTED_PROXY_HOPS: '1',
};

describe('configuration', () => {
  it('accepts a complete production setup and never shows codes on screen there', () => {
    const c = readConfig(live);
    expect(c.drivers).toMatchObject({ payments: 'stripe', email: 'smtp', speech: 'google' });
    expect(c.demoMail).toBe(false);
  });
  it.each([
    ['demo payments', { STRIPE_SECRET_KEY: '' }], ['the local outbox', { SMTP_URL: '' }], ['a short secret', { APP_SECRET: 'short' }],
    ['plain http', { APP_URL: 'http://film.example' }], ['Stripe without a webhook secret', { STRIPE_WEBHOOK_SECRET: '' }], ['one sign-in limit shared by every visitor', { TRUSTED_PROXY_HOPS: '0' }],
  ])('refuses to start in production with %s', (_l, change) => expect(() => readConfig({ ...live, ...change })).toThrow(/Invalid environment/));
});

describe('local storage links', () => {
  let dataDir: string;
  let storage: LocalStorage;
  const secret = 's'.repeat(32);
  beforeAll(async () => { dataDir = await mkdtemp(path.join(tmpdir(), 'mf-store-')); storage = new LocalStorage({ dataDir, APP_SECRET: secret }); });
  afterAll(() => rm(dataDir, { recursive: true, force: true }));
  const use = (url: string, init?: RequestInit) => storage.handle(new Request(`http://x${url}`, { ...init, duplex: 'half' } as RequestInit), url.split('/').at(-1)!);

  it('accepts one upload of the declared size', async () => {
    const { url } = await storage.signedUpload('projects/a/photo', { bytes: 5, contentType: 'image/jpeg' });
    expect((await use(url, { method: 'PUT', body: 'too long' })).status).toBe(413);
    expect(await storage.size('projects/a/photo')).toBeNull();
    expect((await use(url, { method: 'PUT', body: 'hello' })).status).toBe(200);
    expect((await use(url, { method: 'PUT', body: 'again' })).status).toBe(409);
    expect((await use(url)).status).toBe(405);
  });
  it('serves ranges, for video seeking', async () => {
    const url = await storage.signedUrl('projects/a/photo', 60);
    const part = await use(url, { headers: { range: 'bytes=1-3' } });
    expect([part.status, await part.text(), part.headers.get('content-range')]).toEqual([206, 'ell', 'bytes 1-3/5']);
    expect((await use(url, { method: 'PUT', body: 'x' })).status).toBe(405);
  });
  it('refuses expired, altered and repurposed links, and paths outside the store', async () => {
    expect((await use(await storage.signedUrl('projects/a/photo', -1))).status).toBe(403);
    const url = await storage.signedUrl('projects/a/photo', 60);
    expect((await use(`${url.slice(0, -2)}zz`)).status).toBe(403);
    expect(openToken(secret, 'other', url.split('/').at(-1)!)).toBeNull();
    const escape = sealToken(secret, 'storage', { k: '../../etc/passwd', op: 'get', exp: Date.now() + 1000 });
    await expect(use(`/api/storage/${escape}`)).rejects.toThrow('bad storage key');
  });
});

describe('Google speech', () => {
  const config = readConfig(live);
  it('retries only failures that can recover', async () => {
    const status = (s: number) => createSpeech(config, async () => new Response('{}', { status: s })).synthesize('Hi', 'june').catch((e: unknown) => e);
    expect(await status(503)).toMatchObject({ code: 'speech_http_503', retryable: true });
    expect(await status(429)).toMatchObject({ retryable: true });
    expect(await status(400)).toMatchObject({ retryable: false });
  });
});
