import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const flag = z.enum(['0', '1', 'true', 'false']).default('0').transform((v) => v === '1' || v === 'true');
const optional = z.string().optional().transform((v) => v?.trim() || undefined);

const EnvSchema = z.object({
  NODE_ENV: z.string().default('development'),
  APP_URL: z.url().default('http://localhost:3000').transform((u) => u.replace(/\/+$/, '')),
  APP_SECRET: optional,
  DATABASE_URL: z.string().default('postgres://memoryfilm:memoryfilm@localhost:54329/memoryfilm'),
  DATA_DIR: optional,
  /** Lets a production build run with the built-in stand-ins. Never set this on a public site. */
  ALLOW_DEMO_PROVIDERS: flag,

  STORAGE_DRIVER: z.enum(['local', 'supabase']).optional(),
  AUTH_DRIVER: z.enum(['local', 'supabase']).optional(),
  SUPABASE_URL: optional,
  SUPABASE_ANON_KEY: optional,
  SUPABASE_SERVICE_ROLE_KEY: optional,
  SUPABASE_BUCKET: z.string().default('memoryfilm-private'),

  STORY_PROVIDER: z.enum(['local', 'openai']).optional(),
  OPENAI_API_KEY: optional,
  OPENAI_MODEL: z.string().default('gpt-6.1-terra'),
  OPENAI_INPUT_USD_PER_MTOK: z.coerce.number().nonnegative().default(1),
  OPENAI_OUTPUT_USD_PER_MTOK: z.coerce.number().nonnegative().default(5),

  SPEECH_PROVIDER: z.enum(['silent', 'kokoro', 'google']).optional(),
  GOOGLE_TTS_API_KEY: optional,

  PAYMENT_PROVIDER: z.enum(['demo', 'stripe']).optional(),
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,

  EMAIL_DRIVER: z.enum(['outbox', 'smtp']).optional(),
  SMTP_URL: optional,
  EMAIL_FROM: z.string().default('MemoryFilm <hello@localhost>'),
  SUPPORT_EMAIL: z.string().default('support@localhost'),
  OPERATOR_EMAILS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),

  DAILY_FREE_SPEND_USD: z.coerce.number().nonnegative().default(5),
  CHECKOUTS_PAUSED: flag,
  /** Refunds the service may send by itself in one day. Past this, a person has to look first. */
  AUTO_REFUND_DAILY_LIMIT: z.coerce.number().int().nonnegative().default(20),
  /** Checkout closes when a new order would wait longer than this. */
  MAX_WAIT_HOURS: z.coerce.number().positive().max(20).default(6),
  /** Number of trusted reverse proxies in front of the web server. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  REMOTION_BROWSER_EXECUTABLE: optional,
});

export function workspaceRoot(from = process.cwd()): string {
  let dir = from;
  while (!existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
    const up = path.dirname(dir);
    if (up === dir) return from;
    dir = up;
  }
  return dir;
}

export function kokoroDir(dataDir: string) {
  return path.join(dataDir, 'voices', 'kokoro-int8-en-v0_19');
}

export function loadRootEnv() {
  const file = path.join(workspaceRoot(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

const DEV_SECRET = 'development-only-secret-do-not-deploy';

export function readConfig(env: Record<string, string | undefined> = process.env) {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success)
    throw new Error(`Invalid environment:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  const e = parsed.data;
  const root = workspaceRoot();
  const dataDir = path.resolve(root, e.DATA_DIR ?? '.data');
  const drivers = {
    storage: e.STORAGE_DRIVER ?? (e.SUPABASE_SERVICE_ROLE_KEY ? 'supabase' : 'local'),
    auth: e.AUTH_DRIVER ?? (e.SUPABASE_ANON_KEY ? 'supabase' : 'local'),
    story: e.STORY_PROVIDER ?? (e.OPENAI_API_KEY ? 'openai' : 'local'),
    speech: e.SPEECH_PROVIDER ?? (e.GOOGLE_TTS_API_KEY ? 'google' : existsSync(kokoroDir(dataDir)) ? 'kokoro' : 'silent'),
    payments: e.PAYMENT_PROVIDER ?? (e.STRIPE_SECRET_KEY ? 'stripe' : 'demo'),
    email: e.EMAIL_DRIVER ?? (e.SMTP_URL ? 'smtp' : 'outbox'),
  } as const;

  const problems: string[] = [];
  const need = (cond: boolean, driver: string, keys: (keyof typeof e)[]) => {
    if (cond) for (const k of keys) if (!e[k]) problems.push(`${driver} needs ${k}`);
  };
  need(drivers.storage === 'supabase', 'Supabase storage', ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  need(drivers.auth === 'supabase', 'Supabase auth', ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  need(drivers.story === 'openai', 'OpenAI', ['OPENAI_API_KEY']);
  need(drivers.speech === 'google', 'Google speech', ['GOOGLE_TTS_API_KEY']);
  need(drivers.payments === 'stripe', 'Stripe', ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
  need(drivers.email === 'smtp', 'SMTP', ['SMTP_URL']);

  const strict = e.NODE_ENV === 'production' && !e.ALLOW_DEMO_PROVIDERS;
  if (strict) {
    if (!e.APP_SECRET || e.APP_SECRET.length < 32) problems.push('APP_SECRET must be at least 32 characters in production');
    if (drivers.payments === 'demo') problems.push('PAYMENT_PROVIDER=demo is not allowed in production');
    if (drivers.email === 'outbox') problems.push('EMAIL_DRIVER=outbox is not allowed in production');
    if (drivers.speech === 'silent') problems.push('SPEECH_PROVIDER=silent is not allowed in production');
    if (e.TRUSTED_PROXY_HOPS === 0) problems.push('TRUSTED_PROXY_HOPS must be set in production, or every visitor shares one sign-in limit');
    if (!e.APP_URL.startsWith('https://')) problems.push('APP_URL must use https in production');
  }
  if (problems.length) throw new Error(`Invalid environment:\n${problems.map((p) => `  ${p}`).join('\n')}`);

  return {
    ...e,
    APP_SECRET: e.APP_SECRET ?? DEV_SECRET,
    root,
    dataDir,
    drivers,
    /** Shows sign-in codes on screen because no email leaves this machine. */
    demoMail: !strict && drivers.email === 'outbox',
    demoPayments: !strict && drivers.payments === 'demo',
  };
}
export type Config = ReturnType<typeof readConfig>;
