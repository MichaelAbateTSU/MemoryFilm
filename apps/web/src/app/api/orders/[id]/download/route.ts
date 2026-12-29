import { downloadUrl } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const GET = authed(async ({ ctx, user, params }) =>
  new Response(null, { status: 302, headers: { location: await downloadUrl(ctx, user, params.id!), 'cache-control': 'no-store' } }));
