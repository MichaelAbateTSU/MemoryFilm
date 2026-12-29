import { SupportBody } from '@memoryfilm/contracts';
import { openCase, orderView } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user, params }) => {
  await openCase(ctx, user, params.id!, await body(request, SupportBody));
  return orderView(ctx, user, params.id!);
});
