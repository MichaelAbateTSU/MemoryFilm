import { RequestCodeBody } from '@memoryfilm/contracts';
import { requestCode } from '@memoryfilm/services';
import { body, clientIp, open } from '@/lib/server';

export const POST = open(async ({ request, ctx }) => {
  const { email } = await body(request, RequestCodeBody);
  return requestCode(ctx, email, await clientIp());
});
