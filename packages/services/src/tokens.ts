import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const mac = (secret: string, purpose: string, body: string) =>
  createHmac('sha256', secret).update(`${purpose}.${body}`).digest('base64url');

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signed, not encrypted. The purpose keeps a token for one use from working in another. */
export function sealToken(secret: string, purpose: string, value: unknown): string {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${body}.${mac(secret, purpose, body)}`;
}

export function openToken<T>(secret: string, purpose: string, token: string): T | null {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined || !safeEqual(sig, mac(secret, purpose, body))) return null;
  return JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
}

export const keyedHash = (secret: string, purpose: string, value: string) => mac(secret, purpose, value);
export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const newSessionToken = () => randomBytes(32).toString('base64url');
export const newLoginCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
/** No easily confused characters, because customers read this aloud to support. */
export const newReference = () =>
  `MF-${Array.from({ length: 8 }, () => '23456789ABCDEFGHJKMNPQRSTVWXYZ'[randomInt(0, 30)]).join('')}`;
