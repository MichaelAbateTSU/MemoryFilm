import { CheckoutBody } from '@memoryfilm/contracts';
import { startCheckout } from '@memoryfilm/services';
import { authed, body } from '@/lib/server';

export const POST = authed(async ({ request, ctx, user, params }) => startCheckout(ctx, user, params.id!, await body(request, CheckoutBody)));
