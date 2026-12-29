import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import Stripe from 'stripe';
import type { Config } from './config.ts';
import { ProviderError } from './errors.ts';
import { keyedHash } from './tokens.ts';

export type CheckoutSession = { sessionId: string; url: string; expiresAt: Date };
export type SessionStatus = {
  sessionId: string;
  status: 'open' | 'complete' | 'expired';
  paid: boolean;
  paymentId: string | null;
  amountCents: number | null;
  currency: string | null;
  orderId: string | null;
};
export type PaymentEvent =
  | { id: string; type: 'session'; session: SessionStatus }
  /** `refundedCents` is the running total for the payment, not just this refund. */
  | { id: string; type: 'refund'; paymentId: string; refundedCents: number }
  | { id: string; type: 'dispute'; paymentId: string; state: 'open' | 'won' | 'lost' }
  | { id: string; type: 'ignored' };

export type PaymentStatus = { amountCents: number; refundedCents: number };

export type Payments = {
  createCheckout(o: { orderId: string; projectId: string; email: string; name: string; amountCents: number; currency: string; expiresAt: Date; attempt: number }): Promise<CheckoutSession>;
  retrieve(sessionId: string): Promise<SessionStatus>;
  /** Closes an open session so it can no longer be paid. Does nothing if it already ended. */
  expire(sessionId: string): Promise<void>;
  refund(paymentId: string, idempotencyKey: string, amountCents: number): Promise<void>;
  /** What the processor has on record for one payment. */
  payment(paymentId: string): Promise<PaymentStatus>;
  /** Every checkout paid since a date, so payments we never heard about can be found. */
  paidSince(since: Date): Promise<SessionStatus[]>;
  /** Throws when the signature does not match the raw body. */
  parseWebhook(raw: string, signature: string): PaymentEvent;
};

/** Stripe refuses sessions that end in under 30 minutes, so an unsent one is renewed below this. */
export const CHECKOUT_MIN_MINUTES = 31;
export const CHECKOUT_MINUTES = 60;

const fromStripe = (s: Stripe.Checkout.Session): SessionStatus => ({
  sessionId: s.id,
  status: (s.status === 'complete' || s.status === 'expired' ? s.status : 'open') as SessionStatus['status'],
  paid: s.payment_status === 'paid',
  paymentId: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
  amountCents: s.amount_total,
  currency: s.currency,
  orderId: s.client_reference_id,
});

function parse(client: Stripe, secret: string, raw: string, signature: string): PaymentEvent {
  const event = client.webhooks.constructEvent(raw, signature, secret);
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.expired':
      return { id: event.id, type: 'session', session: fromStripe(event.data.object) };
    case 'charge.refunded': {
      const { payment_intent: p, amount_refunded: refundedCents } = event.data.object;
      const paymentId = typeof p === 'string' ? p : p?.id;
      return paymentId ? { id: event.id, type: 'refund', paymentId, refundedCents } : { id: event.id, type: 'ignored' };
    }
    case 'charge.dispute.created':
    case 'charge.dispute.closed': {
      const { payment_intent: p, status } = event.data.object;
      const paymentId = typeof p === 'string' ? p : p?.id;
      const state = event.type === 'charge.dispute.created' ? 'open' : status === 'lost' ? 'lost' : 'won';
      return paymentId ? { id: event.id, type: 'dispute', paymentId, state } : { id: event.id, type: 'ignored' };
    }
    default:
      return { id: event.id, type: 'ignored' };
  }
}

function stripePayments(config: Config): Payments {
  const client = new Stripe(config.STRIPE_SECRET_KEY!, { maxNetworkRetries: 2, timeout: 20_000 });
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      const status = e instanceof Stripe.errors.StripeError ? (e.statusCode ?? 0) : 0;
      throw new ProviderError(`stripe_${status || 'unreachable'}`, status === 0 || status === 429 || status >= 500);
    }
  };
  return {
    async createCheckout({ orderId, projectId, email, name, amountCents, currency, expiresAt, attempt }) {
      const session = await guard(() =>
        client.checkout.sessions.create(
          {
            mode: 'payment',
            allowed_payment_method_types: ['card'],
            customer_email: email,
            client_reference_id: orderId,
            metadata: { order_id: orderId },
            payment_intent_data: { metadata: { order_id: orderId } },
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency,
                  unit_amount: amountCents,
                  tax_behavior: 'inclusive',
                  product_data: { name, description: 'Includes one correction within 24 hours of delivery.' },
                },
              },
            ],
            expires_at: Math.floor(expiresAt.getTime() / 1000),
            success_url: `${config.APP_URL}/orders/${orderId}`,
            cancel_url: `${config.APP_URL}/films/${projectId}?step=preview`,
          },
          // Stripe rejects a repeated key with different details, so everything above comes from the stored order.
          { idempotencyKey: `checkout-${orderId}-${attempt}` },
        ),
      );
      return { sessionId: session.id, url: session.url!, expiresAt: new Date(session.expires_at * 1000) };
    },
    retrieve: async (id) => fromStripe(await guard(() => client.checkout.sessions.retrieve(id))),
    async expire(id) {
      const current = await guard(() => client.checkout.sessions.retrieve(id));
      if (current.status === 'open') await guard(() => client.checkout.sessions.expire(id));
    },
    async refund(paymentId, idempotencyKey, amountCents) {
      await guard(() => client.refunds.create({ payment_intent: paymentId, amount: amountCents }, { idempotencyKey }));
    },
    async payment(paymentId) {
      const { latest_charge: charge, amount_received } = await guard(() => client.paymentIntents.retrieve(paymentId, { expand: ['latest_charge'] }));
      return { amountCents: amount_received, refundedCents: charge && typeof charge !== 'string' ? charge.amount_refunded : 0 };
    },
    async paidSince(since) {
      const found: SessionStatus[] = [];
      await guard(async () => {
        for await (const s of client.checkout.sessions.list({ status: 'complete', created: { gte: Math.floor(since.getTime() / 1000) }, limit: 100 })) found.push(fromStripe(s));
      });
      return found.filter((s) => s.paid);
    },
    parseWebhook: (raw, signature) => parse(client, config.STRIPE_WEBHOOK_SECRET!, raw, signature),
  };
}

type DemoSession = SessionStatus & { url: string; expiresAt: string; refundedCents?: number; refundKeys?: string[]; createdAt?: string };

/**
 * Stands in for Stripe on a laptop. Events are signed and shaped like the real ones, so the
 * webhook route, idempotency and fulfillment run the same code they run in production.
 */
export class DemoPayments implements Payments {
  private readonly client = new Stripe('sk_test_demo');
  private readonly secret: string;
  private readonly dir: string;
  constructor(private readonly config: Pick<Config, 'APP_SECRET' | 'dataDir' | 'APP_URL'>) {
    this.secret = `whsec_${keyedHash(config.APP_SECRET, 'demo-webhook', 'v1')}`;
    this.dir = path.join(config.dataDir, 'demo-payments');
  }
  private file(id: string) {
    if (!/^cs_demo_[\w-]+$/.test(id)) throw new ProviderError('demo_session_missing', false);
    return path.join(this.dir, `${id}.json`);
  }
  private async load(id: string): Promise<DemoSession> {
    if (!existsSync(this.file(id))) throw new ProviderError('demo_session_missing', false);
    return JSON.parse(await readFile(this.file(id), 'utf8')) as DemoSession;
  }
  private async save(s: DemoSession) {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.file(s.sessionId)}.${randomUUID()}`;
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, this.file(s.sessionId));
  }
  async createCheckout(o: { orderId: string; amountCents: number; currency: string; expiresAt: Date }): Promise<CheckoutSession> {
    const sessionId = `cs_demo_${o.orderId}`;
    const existing = await this.load(sessionId).catch(() => null);
    const s: DemoSession = existing ?? {
      sessionId, status: 'open', paid: false, paymentId: null, amountCents: o.amountCents, currency: o.currency,
      orderId: o.orderId, url: `${this.config.APP_URL}/demo-checkout/${sessionId}`,
      expiresAt: o.expiresAt.toISOString(), createdAt: new Date().toISOString(),
    };
    await this.save(s);
    return { sessionId, url: s.url, expiresAt: new Date(s.expiresAt) };
  }
  async retrieve(id: string): Promise<SessionStatus> {
    const s = await this.load(id);
    return s.status === 'open' && new Date(s.expiresAt) < new Date() ? { ...s, status: 'expired' } : s;
  }
  async expire(id: string) {
    const s = await this.load(id);
    if (s.status === 'open') await this.save({ ...s, status: 'expired' });
  }
  private async all(): Promise<DemoSession[]> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    return Promise.all(names.filter((n) => n.endsWith('.json')).map(async (n) => JSON.parse(await readFile(path.join(this.dir, n), 'utf8')) as DemoSession));
  }
  private async byPayment(paymentId: string) {
    const found = (await this.all()).find((s) => s.paymentId === paymentId);
    if (!found) throw new ProviderError('demo_payment_missing', false);
    return found;
  }
  async refund(paymentId: string, key: string, amountCents: number) {
    const s = await this.byPayment(paymentId);
    if (s.refundKeys?.includes(key)) return;
    await this.save({ ...s, refundKeys: [...(s.refundKeys ?? []), key], refundedCents: Math.min(s.amountCents!, (s.refundedCents ?? 0) + amountCents) });
  }
  async payment(paymentId: string): Promise<PaymentStatus> {
    const s = await this.byPayment(paymentId);
    return { amountCents: s.amountCents!, refundedCents: s.refundedCents ?? 0 };
  }
  async paidSince(since: Date): Promise<SessionStatus[]> {
    return (await this.all()).filter((s) => s.paid && (!s.createdAt || new Date(s.createdAt) >= since));
  }
  parseWebhook(raw: string, signature: string) {
    return parse(this.client, this.secret, raw, signature);
  }
  sign(type: string, object: Record<string, unknown>, id = `evt_demo_${randomUUID()}`) {
    const raw = JSON.stringify({ id, object: 'event', type, data: { object } });
    return { raw, signature: this.client.webhooks.generateTestHeaderString({ payload: raw, secret: this.secret }) };
  }
  /** Marks the session paid and returns the signed event Stripe would send. */
  async pay(id: string) {
    const s = await this.load(id);
    if (s.status !== 'open') throw new ProviderError('demo_session_closed', false);
    const paid: DemoSession = { ...s, status: 'complete', paid: true, paymentId: `pi_demo_${randomUUID()}` };
    await this.save(paid);
    return this.sign('checkout.session.completed', {
      id, object: 'checkout.session', status: 'complete', payment_status: 'paid', payment_intent: paid.paymentId,
      amount_total: paid.amountCents, currency: paid.currency, client_reference_id: paid.orderId,
    });
  }
}

export function createPayments(config: Config): Payments {
  return config.drivers.payments === 'stripe' ? stripePayments(config) : new DemoPayments(config);
}
