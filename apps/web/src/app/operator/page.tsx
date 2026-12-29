import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CASE_KINDS, FUNNEL_EVENTS } from '@memoryfilm/contracts';
import type { CaseKind } from '@memoryfilm/contracts';
import { intake, operatorHasKey, operatorOverview } from '@memoryfilm/services';
import { Sheet, Stage, Title } from '@/components/page';
import { formatMoney } from '@/lib/api';
import { context, requirePageUser } from '@/lib/server';
import { Actions, Answer, Unlock } from './actions';

export const metadata: Metadata = { title: 'Orders', robots: { index: false } };
const when = (d: Date | null) => (d ? d.toISOString().slice(5, 16).replace('T', ' ') : '');
const usd = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;
const CLOSED = { overdue: 'a paid film is overdue', failing: 'renders keep failing', no_worker: 'no worker is picking up films', too_busy: 'the line is too long' };

export default async function Page({ searchParams }: { searchParams: Promise<{ find?: string }> }) {
  const user = await requirePageUser('/operator');
  if (!user.operator) notFound();
  if (!user.operatorReady)
    return (
      <Stage>
        <Title lead="One more step before you can see or change orders.">Orders</Title>
        <div className="mt-8"><Unlock enrolled={await operatorHasKey(context(), user)} /></div>
      </Stage>
    );
  const { find } = await searchParams;
  const ctx = context();
  const [{ orders, cases, alerts, history, money, funnel }, door] = await Promise.all([operatorOverview(ctx, typeof find === 'string' ? find : undefined), intake(ctx)]);
  const perSale = money.paid ? usd(money.spent_30 / money.paid) : 'no sales yet';
  const paused = ctx.config.CHECKOUTS_PAUSED ? 'you paused them' : door.closed && CLOSED[door.closed];
  return (
    <Sheet>
      <Title lead={paused ? `New orders are closed because ${paused}.` : `New orders are open. The next film would wait about ${door.waitMinutes} minutes.`}>Orders</Title>
      <div className="mt-9">
        {alerts.length > 0 && (
          <section className="mb-9 rounded-panel bg-stage p-5">
            <h2 className="mb-2 title-2">Needs a person</h2>
            <ul className="space-y-1">{alerts.map((a) => <li key={a.dedupe_key}><strong>{a.kind.replaceAll('_', ' ')}</strong> {a.reference} {when(a.created_at)} UTC</li>)}</ul>
          </section>
        )}
        {cases.length > 0 && (
          <section className="mb-9">
            <h2 className="mb-2 title-2">Messages</h2>
            {cases.map((c) => (
              <article key={`${c.order_id}${c.number}`} className="max-w-3xl border-t-3 border-line py-4">
                <h3>{c.reference}: {CASE_KINDS[c.kind as CaseKind]}</h3>
                <p className="mt-1 break-words whitespace-pre-line">{c.message ?? 'No message.'}</p>
                <Answer orderId={c.order_id} number={c.number} />
              </article>
            ))}
          </section>
        )}
        <form className="mb-6 flex max-w-xl items-end gap-3">
          <label className="flex-1"><span className="label">Find an order</span><input className="field" name="find" placeholder="MF-" autoComplete="off" defaultValue={find} /></label>
          <button className="btn-plain">Find</button>
        </form>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Orders">
          <table className="w-full min-w-4xl border-collapse text-left text-[16px]">
            <thead><tr className="border-b-3 border-ink">{['Order', 'Payment', 'Film', 'Tries', 'Error', 'Render', 'Paid (UTC)', 'Due (UTC)', 'Email', 'Actions'].map((h) => <th key={h} className="py-2 pr-4 font-bold">{h}</th>)}</tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-b-2 border-line align-top">
                  <td className="py-3 pr-4 font-bold whitespace-nowrap">{o.reference}</td>
                  <td className="py-3 pr-4">{formatMoney(o.amount_cents)} {o.payment_state.replace('_', ' ')}{o.refunded_cents > 0 && `, ${formatMoney(o.refunded_cents)} returned`}{o.duplicate && ', paid twice'}{o.dispute_state && `, dispute ${o.dispute_state}`}</td>
                  <td className="py-3 pr-4">{o.film_deleted ? 'deleted' : (o.export_state ?? 'none')}{(o.edition ?? 1) > 1 && `, correction ${o.edition! - 1}`}</td>
                  <td className="py-3 pr-4">{o.attempts}</td>
                  <td className="py-3 pr-4">{o.error_code ?? o.last_error_code}</td>
                  <td className="py-3 pr-4">{o.render_ms && `${Math.round(o.render_ms / 1000)} s`}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">{when(o.paid_at)}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">{o.completed_at ? 'delivered' : when(o.due_at)}</td>
                  <td className="py-3 pr-4">{o.email_state}</td>
                  <td className="py-1"><Actions id={o.id} reference={o.reference} retry={o.export_state === 'failed' && o.payment_state === 'paid'} returned={o.refunded_cents} left={o.payment_state === 'paid' && o.dispute_state !== 'open' && o.dispute_state !== 'lost' ? o.amount_cents - o.refunded_cents : 0} grant={o.payment_state === 'paid' && o.completed_at !== null && !o.film_deleted} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {orders.length === 0 && <p className="py-8 text-soft">{find ? 'No order has that number.' : 'No orders yet.'}</p>}
        </div>
        <div className="mt-12 grid gap-12 lg:grid-cols-2">
          <section>
            <h2 className="mb-3 title-2">Last 30 days</h2>
            <p className="mb-4 max-w-md text-soft">Took {formatMoney(money.sales_30)}, returned {formatMoney(money.refunds_30)}. Free previews cost {usd(money.spent_today)} today and {usd(money.spent_30)} in 30 days, across {money.previews} films. That is {perSale} for each of {money.paid} sales.</p>
            <dl className="grid max-w-md grid-cols-[1fr_auto] gap-y-1">{FUNNEL_EVENTS.map((n) => <div key={n} className="contents"><dt>{n.replaceAll('_', ' ')}</dt><dd className="text-right tabular-nums">{funnel[n] ?? 0}</dd></div>)}</dl>
          </section>
          <section>
            <h2 className="mb-3 title-2">What operators did</h2>
            <ul className="space-y-1.5">{history.map((h) => <li key={h.id}>{when(h.created_at)} <strong>{h.action.replaceAll('_', ' ')}</strong> {h.reference} {h.detail} <span className="break-all text-soft">{h.email}</span></li>)}</ul>
          </section>
        </div>
      </div>
    </Sheet>
  );
}
