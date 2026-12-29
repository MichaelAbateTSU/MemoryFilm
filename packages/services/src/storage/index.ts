import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Config } from '../config.ts';
import { AppError, ProviderError } from '../errors.ts';
import { openToken, sealToken } from '../tokens.ts';

export type SignedUpload = { url: string; method: 'PUT'; headers: Record<string, string> };
export type Storage = {
  signedUpload(key: string, opts: { bytes: number; contentType: string }): Promise<SignedUpload>;
  signedUrl(key: string, seconds: number, opts?: { download?: string }): Promise<string>;
  size(key: string): Promise<number | null>;
  download(key: string, file: string): Promise<void>;
  put(key: string, body: Buffer | { file: string }, contentType: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  remove(key: string): Promise<void>;
  removePrefix(prefix: string): Promise<number>;
};

type LocalToken = { k: string; op: 'get' | 'put'; exp: number; n?: number; t?: string; d?: string };

export class LocalStorage implements Storage {
  readonly root: string;
  constructor(private readonly config: Pick<Config, 'dataDir' | 'APP_SECRET'>) {
    this.root = path.join(config.dataDir, 'storage');
  }
  private file(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('bad storage key');
    return full;
  }
  private url(token: LocalToken) {
    return `/api/storage/${sealToken(this.config.APP_SECRET, 'storage', token)}`;
  }
  async signedUpload(key: string, { bytes, contentType }: { bytes: number; contentType: string }): Promise<SignedUpload> {
    return {
      url: this.url({ k: key, op: 'put', exp: Date.now() + 15 * 60_000, n: bytes, t: contentType }),
      method: 'PUT',
      headers: { 'content-type': contentType },
    };
  }
  async signedUrl(key: string, seconds: number, opts: { download?: string } = {}) {
    return this.url({ k: key, op: 'get', exp: Date.now() + seconds * 1000, d: opts.download });
  }
  async size(key: string) {
    return stat(this.file(key)).then((s) => s.size, () => null);
  }
  async download(key: string, file: string) {
    await copyFile(this.file(key), file);
  }
  async put(key: string, body: Buffer | { file: string }) {
    const to = this.file(key);
    await mkdir(path.dirname(to), { recursive: true });
    const tmp = `${to}.${randomUUID()}.part`;
    if (Buffer.isBuffer(body)) await writeFile(tmp, body);
    else await copyFile(body.file, tmp);
    await rename(tmp, to);
  }
  async list(prefix: string) {
    const dir = this.file(prefix.replace(/\/$/, ''));
    const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
    return entries
      .filter((e) => e.isFile() && !e.name.endsWith('.part'))
      .map((e) => path.relative(this.root, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  }
  async remove(key: string) {
    await rm(this.file(key), { force: true });
  }
  async removePrefix(prefix: string) {
    const count = (await this.list(prefix)).length;
    await rm(this.file(prefix.replace(/\/$/, '')), { recursive: true, force: true });
    return count;
  }

  /** Serves the signed URLs above. Used by one route in the web app. */
  async handle(request: Request, sealed: string): Promise<Response> {
    const token = openToken<LocalToken>(this.config.APP_SECRET, 'storage', sealed);
    if (!token || token.exp < Date.now()) return new Response('This link has expired.', { status: 403 });
    return token.op === 'put' ? this.receive(request, token) : this.serve(request, token);
  }
  private async receive(request: Request, token: LocalToken) {
    if (request.method !== 'PUT' || !request.body) return new Response(null, { status: 405 });
    if ((await this.size(token.k)) !== null) return new Response('Already uploaded.', { status: 409 });
    const to = this.file(token.k);
    await mkdir(path.dirname(to), { recursive: true });
    const tmp = `${to}.${randomUUID()}.part`;
    let seen = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        seen += chunk.length;
        done(seen > token.n! ? new AppError(413, 'too_large', 'This file is larger than it said it was.') : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(request.body as never), limit, createWriteStream(tmp));
      await rename(tmp, to);
    } catch (e) {
      await rm(tmp, { force: true });
      return new Response(null, { status: e instanceof AppError ? e.status : 400 });
    }
    // A body with a type, because Firefox otherwise reports an empty reply as broken XML.
    return new Response('ok', { headers: { 'content-type': 'text/plain' } });
  }
  private async serve(request: Request, token: LocalToken) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    const size = await this.size(token.k);
    if (size === null) return new Response(null, { status: 404 });
    const headers = new Headers({
      'content-type': TYPES[path.extname(token.k)] ?? 'application/octet-stream',
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    });
    if (token.d) headers.set('content-disposition', `attachment; filename="${token.d.replace(/[^\w. -]/g, '_')}"`);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
    let start = 0;
    let end = size - 1;
    if (range && (range[1] || range[2])) {
      start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      headers.set('content-range', `bytes ${start}-${end}/${size}`);
    }
    headers.set('content-length', String(end - start + 1));
    const status = headers.has('content-range') ? 206 : 200;
    if (request.method === 'HEAD') return new Response(null, { status, headers });
    return new Response(Readable.toWeb(createReadStream(this.file(token.k), { start, end })) as ReadableStream, { status, headers });
  }
}

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4' };

export const uploadsBucket = (config: Pick<Config, 'SUPABASE_BUCKET'>) => `${config.SUPABASE_BUCKET}-uploads`;

function supabaseStorage(config: Config): Storage {
  const client = createClient(config.SUPABASE_URL!, config.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  // Browsers write only to the uploads bucket, which refuses anything over the photo size limit.
  const main = client.storage.from(config.SUPABASE_BUCKET);
  const incoming = client.storage.from(uploadsBucket(config));
  const bucketFor = (key: string) => (key.endsWith('/original') ? incoming : main);
  const check = <T>(r: { data: T | null; error: unknown }): T => {
    if (r.error || r.data === null) throw new ProviderError('storage_failed', true);
    return r.data;
  };
  const list = async (prefix: string, bucket = main): Promise<string[]> => {
    const dir = prefix.replace(/\/$/, '');
    const out: string[] = [];
    for (let offset = 0; ; offset += 100) {
      const page = check(await bucket.list(dir, { limit: 100, offset }));
      for (const item of page) out.push(...(item.id === null ? await list(`${dir}/${item.name}`, bucket) : [`${dir}/${item.name}`]));
      if (page.length < 100) return out;
    }
  };
  return {
    async signedUpload(key, { contentType }) {
      const { signedUrl } = check(await bucketFor(key).createSignedUploadUrl(key));
      return { url: signedUrl, method: 'PUT', headers: { 'content-type': contentType, 'x-upsert': 'false' } };
    },
    async signedUrl(key, seconds, opts) {
      return check(await bucketFor(key).createSignedUrl(key, seconds, { download: opts?.download })).signedUrl;
    },
    async size(key) {
      const slash = key.lastIndexOf('/');
      const name = key.slice(slash + 1);
      const found = check(await bucketFor(key).list(key.slice(0, slash), { search: name })).find((f) => f.name === name);
      return found ? Number(found.metadata?.size ?? 0) : null;
    },
    async download(key, file) {
      const { signedUrl } = check(await bucketFor(key).createSignedUrl(key, 300));
      const res = await fetch(signedUrl, { signal: AbortSignal.timeout(120_000) }).catch(() => null);
      if (!res?.ok || !res.body) throw new ProviderError('storage_failed', true);
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
    },
    async put(key, body, contentType) {
      const data = Buffer.isBuffer(body) ? body : await readFile(body.file);
      check(await bucketFor(key).upload(key, data, { contentType, upsert: true }));
    },
    list: (prefix) => list(prefix),
    async remove(key) {
      check(await bucketFor(key).remove([key]));
    },
    async removePrefix(prefix) {
      let count = 0;
      for (const bucket of [main, incoming]) {
        const keys = await list(prefix, bucket);
        for (let i = 0; i < keys.length; i += 100) check(await bucket.remove(keys.slice(i, i + 100)));
        count += keys.length;
      }
      return count;
    },
  };
}

export function createStorage(config: Config): Storage {
  return config.drivers.storage === 'supabase' ? supabaseStorage(config) : new LocalStorage(config);
}
