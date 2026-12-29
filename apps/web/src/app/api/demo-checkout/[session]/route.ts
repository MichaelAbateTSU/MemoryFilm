import { AppError, DemoPayments, handlePaymentWebhook } from '@memoryfilm/services';
import { authed } from '@/lib/server';

/** Plays the part of Stripe's payment page, then delivers the signed event through the real webhook code. */
export const POST = authed(async ({ ctx, params }) => {
  if (!(ctx.payments instanceof DemoPayments)) throw new AppError(404, 'not_found', 'Demo payments are off.');
  const { orderId } = await ctx.payments.retrieve(params.session!);
  const { raw, signature } = await ctx.payments.pay(params.session!);
  await handlePaymentWebhook(ctx, raw, signature);
  return { url: `/orders/${orderId}` };
});
