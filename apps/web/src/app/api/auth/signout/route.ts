import { cookies } from 'next/headers';
import { signOut } from '@memoryfilm/services';
import { SESSION_COOKIE, open } from '@/lib/server';

export const POST = open(async ({ ctx }) => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await signOut(ctx, token);
  jar.delete(SESSION_COOKIE);
});
