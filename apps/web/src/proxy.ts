import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const dev = process.env.NODE_ENV !== 'production';

/** Built per request. The storage address is only known where the server runs, and each page gets its own script nonce. */
function policy(nonce: string): string {
  const supabase = process.env.SUPABASE_URL ? ` ${new URL(process.env.SUPABASE_URL).origin}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${supabase}`,
    `media-src 'self' blob: data:${supabase}`,
    `connect-src 'self' blob: data:${supabase}${dev ? ' ws: wss:' : ''}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const csp = policy(btoa(crypto.randomUUID()));
  const headers = new Headers(request.headers);
  // Next reads the nonce from this header and puts it on its own scripts.
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = { matcher: ['/((?!api/|_next/|film/|demo/|icon|robots|sitemap|opengraph).*)'] };
