import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import type { z } from 'zod';
import { AppError, ProviderError, SESSION_DAYS, createContext, readConfig, userFromToken } from '@memoryfilm/services';
import type { Ctx, User } from '@memoryfilm/services';
import type { ApiError } from '@memoryfilm/contracts';

const shared = globalThis as unknown as { memoryfilmSql?: Ctx['sql'] };
let ctx: Ctx | undefined;
/**
 * Created on first use, so building the site needs no database or keys. Only the connection pool is
 * global. Next bundles routes separately, and classes from another bundle fail `instanceof` here.
 */
export function context(): Ctx {
  ctx ??= createContext(readConfig(), { sql: shared.memoryfilmSql });
  shared.memoryfilmSql = ctx.sql;
  return ctx;
}

export const SESSION_COOKIE = 'mf_session';

export async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400, secure: context().config.APP_URL.startsWith('https://'),
  });
}
export const sessionToken = async () => (await cookies()).get(SESSION_COOKIE)?.value;
export async function currentUser(): Promise<User | null> {
  // Cookies first: this is what tells Next the page cannot be built ahead of time.
  const token = await sessionToken();
  return token ? userFromToken(context(), token) : null;
}
export async function requirePageUser(next: string): Promise<User> {
  const user = await currentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}

/** With no trusted proxy configured the header could be forged, so everyone shares one bucket. */
export async function clientIp(): Promise<string> {
  const hops = context().config.TRUSTED_PROXY_HOPS;
  if (hops === 0) return 'direct';
  const chain = ((await headers()).get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return chain.at(-hops) ?? 'unknown';
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') === null;
  const host = new URL(origin).host;
  return host === request.headers.get('x-forwarded-host') || host === request.headers.get('host') || host === new URL(context().config.APP_URL).host;
}

type Params = Record<string, string>;
type Handler<A> = (args: { request: Request; params: Params; user: A; ctx: Ctx }) => Promise<Response | unknown>;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function fail(e: unknown, requestId: string): Response {
  const reply = (status: number, code: string, message: string, details?: unknown, extra: Record<string, string> = {}) =>
    Response.json({ error: { code, message, requestId, details } } satisfies ApiError, { status, headers: { 'x-request-id': requestId, ...extra } });
  if (e instanceof AppError) {
    const retry = (e.details as { retryAfter?: number } | undefined)?.retryAfter;
    return reply(e.status, e.code, e.message, e.details, retry ? { 'retry-after': String(retry) } : {});
  }
  if (e instanceof ZodError) return reply(400, 'invalid', 'Something in that request was not right.', e.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  if (e instanceof ProviderError) {
    console.error(JSON.stringify({ event: 'provider_error', requestId, code: e.code }));
    return reply(503, 'provider_unavailable', 'A service we rely on is not responding. Your work is saved. Please try again.');
  }
  console.error(JSON.stringify({
    event: 'request_error', requestId, error: e instanceof Error ? e.name : typeof e, code: (e as { code?: string } | null)?.code,
    frames: e instanceof Error ? e.stack?.split('\n').filter((l) => l.trim().startsWith('at ')).slice(0, 5) : undefined,
    ...(process.env.NODE_ENV === 'production' ? {} : { message: e instanceof Error ? e.message : String(e) }),
  }));
  return reply(500, 'internal', 'Something went wrong on our side. Please try again.');
}

function build<A>(authorize: () => Promise<A>, handler: Handler<A>) {
  return async (request: Request, route: { params: Promise<Params> }): Promise<Response> => {
    const requestId = randomUUID();
    try {
      // Next passes undefined here for routes without a dynamic segment.
      const params = ((await route.params) as Params | undefined) ?? {};
      if (request.method !== 'GET' && request.method !== 'HEAD' && !sameOrigin(request)) throw new AppError(403, 'cross_site', 'This request came from another site.');
      for (const key of ['id', 'assetId']) if (params[key] !== undefined && !UUID.test(params[key])) throw new AppError(404, 'not_found', 'We could not find that.');
      const result = await handler({ request, params, user: await authorize(), ctx: context() });
      if (result instanceof Response) return result;
      return Response.json(result ?? { ok: true }, { headers: { 'x-request-id': requestId, 'cache-control': 'no-store' } });
    } catch (e) {
      return fail(e, requestId);
    }
  };
}

/** Routes for signed-in customers. */
export const authed = (handler: Handler<User>) =>
  build(async () => {
    const user = await currentUser();
    if (!user) throw new AppError(401, 'signed_out', 'Please sign in again.');
    return user;
  }, handler);
export const open = (handler: Handler<User | null>) => build(currentUser, handler);
export const operatorOnly = (handler: Handler<User>) =>
  build(async () => {
    const user = await currentUser();
    if (!user?.operator) throw new AppError(404, 'not_found', 'We could not find that.');
    if (!user.operatorReady) throw new AppError(403, 'code_needed', 'Your operator session ended. Enter a new code.');
    return user;
  }, handler);

export async function body<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const text = await request.text();
  if (text.length > 200_000) throw new AppError(413, 'too_large', 'That request is too large.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AppError(400, 'invalid', 'That request was not valid JSON.');
  }
  return schema.parse(value);
}
