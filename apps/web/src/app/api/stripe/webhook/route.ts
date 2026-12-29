import { AppError, handlePaymentWebhook } from '@memoryfilm/services';
import { context } from '@/lib/server';

/** Answers only after the event and any render job are stored, so a lost reply is safe to repeat. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return Response.json({ error: 'too_large' }, { status: 413 });
  try {
    await handlePaymentWebhook(context(), raw, request.headers.get('stripe-signature') ?? '');
    return Response.json({ received: true });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.code }, { status: e.status });
    console.error(JSON.stringify({ event: 'webhook_error', error: e instanceof Error ? e.name : typeof e }));
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
