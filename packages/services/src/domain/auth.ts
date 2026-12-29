import { createClient } from '@supabase/supabase-js';
import { TERMS_VERSION } from '@memoryfilm/contracts';
import { AppError, ProviderError } from '../errors.ts';
import { keyedHash, newLoginCode, newSessionToken, safeEqual, sha256 } from '../tokens.ts';
import { rateLimit } from './context.ts';
import type { Ctx } from './context.ts';

export type User = { id: string; email: string; operator: boolean; /** Has typed an authenticator code in this session recently. */ operatorReady: boolean };
export const SESSION_DAYS = 30;
const CODE_MINUTES = 15;
const CODE_TRIES = 5;

const supabase = (ctx: Ctx) =>
  createClient(ctx.config.SUPABASE_URL!, ctx.config.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const codeHash = (ctx: Ctx, email: string, code: string) => keyedHash(ctx.config.APP_SECRET, 'login-code', `${email}:${code}`);

/** Returns the code only when mail goes to the local outbox, where nobody else can receive it. */
export async function requestCode(ctx: Ctx, email: string, ip: string): Promise<{ demoCode: string | null }> {
  // Phone networks put thousands of people behind one address, so the address limit is loose and the email limit is tight.
  await rateLimit(ctx, `code-ip:${ip}`, 120, 3600);
  await rateLimit(ctx, `code-email:${email}`, 5, 3600);
  if (ctx.config.drivers.auth === 'supabase') {
    const { error } = await supabase(ctx).auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw new ProviderError('auth_send_failed', true);
    return { demoCode: null };
  }
  const code = newLoginCode();
  await ctx.sql`
    insert into login_codes (email, code_hash, expires_at)
    values (${email}, ${codeHash(ctx, email, code)}, now() + make_interval(mins => ${CODE_MINUTES}))`;
  await ctx.mailer.send({
    to: email, key: `code:${email}:${code}:${Date.now()}`, subject: `${code} is your MemoryFilm code`,
    text: `Your code is ${code}.\n\nType it on the page where you asked for it. It works for ${CODE_MINUTES} minutes.\n\nIf you did not ask for this, you can ignore this email.`,
  });
  return { demoCode: ctx.config.demoMail ? code : null };
}

async function checkLocalCode(ctx: Ctx, email: string, code: string): Promise<boolean> {
  // The attempt is counted before comparing, so parallel guesses cannot exceed the limit.
  const [row] = await ctx.sql<{ id: string; code_hash: string }[]>`
    update login_codes set attempts = attempts + 1
    where id = (select id from login_codes where email = ${email} order by created_at desc limit 1)
      and used_at is null and expires_at > now() and attempts < ${CODE_TRIES}
    returning id, code_hash`;
  if (!row || !safeEqual(row.code_hash, codeHash(ctx, email, code))) return false;
  return (await ctx.sql`update login_codes set used_at = now() where id = ${row.id} and used_at is null returning id`).length === 1;
}

export async function verifyCode(ctx: Ctx, email: string, code: string, ip: string): Promise<{ token: string }> {
  await rateLimit(ctx, `verify-ip:${ip}`, 240, 3600);
  await rateLimit(ctx, `verify-email:${email}`, 15, 3600);
  let authId: string | null = null;
  let ok: boolean;
  if (ctx.config.drivers.auth === 'supabase') {
    const { data, error } = await supabase(ctx).auth.verifyOtp({ email, token: code, type: 'email' });
    ok = !error;
    authId = data.user?.id ?? null;
  } else ok = await checkLocalCode(ctx, email, code);
  if (!ok) throw new AppError(400, 'bad_code', 'That code did not work. Check the newest email, or ask for another code.');
  const token = newSessionToken();
  await ctx.sql.begin(async (tx) => {
    const [user] = await tx<{ id: string }[]>`
      insert into users (email, adult_confirmed_at, terms_version, terms_accepted_at, auth_id) values (${email}, now(), ${TERMS_VERSION}, now(), ${authId})
      on conflict (email) do update set adult_confirmed_at = coalesce(users.adult_confirmed_at, now()), last_sign_in_at = now(), auth_id = coalesce(excluded.auth_id, users.auth_id),
        terms_accepted_at = case when users.terms_version is distinct from excluded.terms_version then now() else users.terms_accepted_at end,
        terms_version = excluded.terms_version returning id`;
    await tx`
      insert into sessions (token_hash, user_id, expires_at)
      values (${sha256(token)}, ${user!.id}, now() + make_interval(days => ${SESSION_DAYS}))`;
  });
  return { token };
}

export async function userFromToken(ctx: Ctx, token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const [row] = await ctx.sql<{ id: string; email: string; elevated: boolean }[]>`
    select u.id, u.email, coalesce(s.operator_until > now(), false) as elevated from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now()`;
  if (!row) return null;
  const operator = ctx.config.OPERATOR_EMAILS.includes(row.email);
  return { id: row.id, email: row.email, operator, operatorReady: operator && row.elevated };
}

export async function signOutEverywhere(ctx: Ctx, user: User) {
  await ctx.sql`delete from sessions where user_id = ${user.id}`;
}

/** Removes the address from the sign-in provider as well. */
export async function removeSignIn(ctx: Ctx, authId: string) {
  if (ctx.config.drivers.auth !== 'supabase' || !ctx.config.SUPABASE_SERVICE_ROLE_KEY) return;
  const admin = createClient(ctx.config.SUPABASE_URL!, ctx.config.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.deleteUser(authId);
  if (error && error.status !== 404) throw new ProviderError('auth_delete_failed', true);
}

export async function signOut(ctx: Ctx, token: string) {
  await ctx.sql`delete from sessions where token_hash = ${sha256(token)}`;
}
