import { cookies } from 'next/headers';
import { signOutEverywhere } from '@memoryfilm/services';
import { SESSION_COOKIE, authed } from '@/lib/server';

export const POST = authed(async ({ ctx, user }) => {
  await signOutEverywhere(ctx, user);
  (await cookies()).delete(SESSION_COOKIE);
});
