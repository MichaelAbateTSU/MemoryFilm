import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

/** Gives the renderer's browser read access to one job's files, on this machine only, behind a random path. */
export async function serveDirs(dirs: Record<string, string>): Promise<{ base: string; close(): Promise<void> }> {
  const secret = randomBytes(16).toString('hex');
  const server = createServer(async (req, res) => {
    const [, key, mount, ...rest] = decodeURIComponent(new URL(req.url!, 'http://x').pathname).split('/');
    const root = key === secret && mount ? dirs[mount] : undefined;
    const file = root ? path.resolve(root, rest.join('/')) : '';
    if (!root || !file.startsWith(path.resolve(root) + path.sep)) return void res.writeHead(404).end();
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return void res.writeHead(404).end();
    const headers: Record<string, string | number> = {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'access-control-allow-origin': '*', 'accept-ranges': 'bytes',
    };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(info.size - 1, Number(range[2])) : info.size - 1;
    headers['content-length'] = Math.max(0, end - start + 1);
    if (range) headers['content-range'] = `bytes ${start}-${end}/${info.size}`;
    res.writeHead(range ? 206 : 200, headers);
    createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}/${secret}`,
    close: () => new Promise((ok) => {
      server.closeAllConnections();
      server.close(() => ok());
    }),
  };
}
