import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DemoPayments } from '@memoryfilm/services';
import { Stage, Title } from '@/components/page';
import { formatMoney } from '@/lib/api';
import { context, requirePageUser } from '@/lib/server';
import { DemoPay } from './pay';

export const metadata: Metadata = { title: 'Demo checkout', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ session: string }> }) {
  const { session } = await params;
  const { payments } = context();
  if (!(payments instanceof DemoPayments)) notFound();
  await requirePageUser(`/demo-checkout/${session}`);
  const s = await payments.retrieve(session).catch(() => notFound());
  return (
    <Stage>
      <Title lead="This page stands in for Stripe while the site has no payment keys. No card is needed and no money moves.">Demo checkout</Title>
      <p className="my-8 flex justify-between gap-6 border-y-3 border-ink py-4 text-xl"><span>MemoryFilm, one full HD film</span><strong>{formatMoney(s.amountCents!, s.currency!)}</strong></p>
      {s.status === 'open' ? <DemoPay session={session} /> : <p>This checkout is {s.status === 'complete' ? 'already paid' : 'closed'}.</p>}
    </Stage>
  );
}
