import { cookies } from 'next/headers';
import { CloseAccountBody } from '@memoryfilm/contracts';
import { closeAccount } from '@memoryfilm/services';
import { SESSION_COOKIE, authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user }) => {
  await closeAccount(ctx, user, (await body(request, CloseAccountBody)).email);
  (await cookies()).delete(SESSION_COOKIE);
});
