import { VerifyCodeBody } from '@memoryfilm/contracts';
import { verifyCode } from '@memoryfilm/services';
import { body, clientIp, open, setSession } from '@/lib/server';

export const POST = open(async ({ request, ctx }) => {
  const { email, code } = await body(request, VerifyCodeBody);
  const { token } = await verifyCode(ctx, email, code, await clientIp());
  await setSession(token);
});
