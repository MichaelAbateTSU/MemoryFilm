import { exportAccount } from '@memoryfilm/services';
import { authed } from '@/lib/server';

export const GET = authed(async ({ ctx, user }) =>
  new Response(JSON.stringify(await exportAccount(ctx, user), null, 2), {
    headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="memoryfilm-my-data.json"', 'cache-control': 'no-store' },
  }));
