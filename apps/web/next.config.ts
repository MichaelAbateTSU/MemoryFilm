import path from 'node:path';
import { existsSync } from 'node:fs';
import type { NextConfig } from 'next';

const root = path.resolve(import.meta.dirname, '../..');
const env = path.join(root, '.env');
if (existsSync(env)) process.loadEnvFile(env);

const dev = process.env.NODE_ENV !== 'production';

export default {
  outputFileTracingRoot: root,
  turbopack: { root },
  transpilePackages: ['@memoryfilm/contracts', '@memoryfilm/db', '@memoryfilm/film', '@memoryfilm/services', '@memoryfilm/story'],
  serverExternalPackages: ['postgres', 'nodemailer', 'stripe', 'openai', '@supabase/supabase-js'],
  poweredByHeader: false,
  allowedDevOrigins: ['*.app.github.dev', '*.githubpreview.dev'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]),
        ],
      },
      { source: '/film/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
    ];
  },
} satisfies NextConfig;
