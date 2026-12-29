import type { Metadata } from 'next';
import Link from 'next/link';
import { accountView, listProjects } from '@memoryfilm/services';
import { Sheet, Title } from '@/components/page';
import { context, requirePageUser } from '@/lib/server';
import { formatDate, formatMoney } from '@/lib/api';
import { AccountActions } from './actions';

export const metadata: Metadata = { title: 'Account' };
const STATE: Record<string, string> = { queued: 'Paid, in line', rendering: 'Being made', checking: 'Being checked', ready: 'Delivered', failed: 'Delayed', refunded: 'Refunded' };

export default async function Page() {
  const user = await requirePageUser('/account');
  const { config } = context();
  const [account, films] = await Promise.all([accountView(context(), user), listProjects(context(), user)]);
  const names = new Map(films.map((f) => [f.orderId, f.name]));
  return (
    <Sheet>
      <Title lead={<span className="break-words">Signed in as {account.email}</span>}>Account</Title>
      <div className="mt-10 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start">
        <section>
          <h2 className="title-2">Orders</h2>
          {account.orders.length === 0 ? <p className="mt-3">You have not bought a film yet.</p> : (
            <ul className="mt-4 overflow-hidden rounded-panel [&>li:nth-child(odd)]:bg-tint">
              {account.orders.map((o) => (
                <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 px-5 py-3">
                  <div>
                    <Link href={`/orders/${o.id}`} className="link inline-flex min-h-11 items-center text-[20px]">{names.get(o.id) ? <>For {names.get(o.id)}<span className="sr-only">, order {o.reference}</span></> : <><span className="sr-only">Order </span>{o.reference}</>}</Link>
                    <p className="text-[16px]">{names.get(o.id) && `${o.reference}. `}{formatDate(o.createdAt)}. {STATE[o.state]}{o.filmDeleted && o.state === 'ready' ? ', then deleted' : ''}.</p>
                  </div>
                  <p className="text-right font-title text-[22px] font-black tabular-nums">{formatMoney(o.amountCents, o.currency)}{o.refundedCents > 0 && <span className="block font-sans text-[16px] font-normal">{formatMoney(o.refundedCents, o.currency)} returned</span>}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="title-2">Your data</h2>
          <p className="mt-3">The download has your account details, orders, films and messages, with links to your photos and recordings that work for about an hour. To correct your email, write to <a className="link" href={`mailto:${config.SUPPORT_EMAIL}`}>{config.SUPPORT_EMAIL}</a>.</p>
          <AccountActions email={account.email} />
        </section>
      </div>
    </Sheet>
  );
}
