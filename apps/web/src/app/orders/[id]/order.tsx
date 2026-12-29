'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Download } from 'lucide-react';
import { CASE_KINDS } from '@memoryfilm/contracts';
import type { CaseKind, OrderState, OrderView } from '@memoryfilm/contracts';
import { Count, Words } from '@/components/lyric';
import { DeleteFilm } from '@/components/delete-film';
import { InAppHint } from '@/components/in-app-hint';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { api, formatDate, formatDay, formatMoment, formatMoney, messageOf } from '@/lib/api';

const STAGES: { state: OrderState; label: string }[] = [
  { state: 'queued', label: 'In line' },
  { state: 'rendering', label: 'Making the film' },
  { state: 'checking', label: 'Checking the file' },
  { state: 'ready', label: 'Ready to download' },
];
const HEAD: Record<OrderState, string> = {
  awaiting_payment: 'Waiting for your payment', queued: 'Thank you. Your film is next.', rendering: 'Your film is being made', checking: 'Almost there',
  ready: 'Your film is ready', failed: 'We hit a problem', refunded: 'This order was refunded', expired: 'This checkout ended',
};

function Help({ order, support, onChange }: { order: OrderView; support: string; onChange: (o: OrderView) => void }) {
  const [kind, setKind] = useState<CaseKind | ''>('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const waiting = order.cases.some((c) => c.state === 'open');
  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      onChange(await api<OrderView>(`/api/orders/${order.id}/support`, { body: { kind, message } }));
      setKind('');
      setMessage('');
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="help">
      <h2 id="help" className="title-2">Need help with this order?</h2>
      {order.cases.map((c) => (
        <div key={c.number} className="mt-4 rounded-field bg-tint px-4 py-3" data-testid="case">
          <p className="font-bold">{CASE_KINDS[c.kind]}</p>
          <p className="text-[16px] text-soft">Sent {formatDate(c.createdAt)}. {c.state === 'open' ? 'We will answer by email and here.' : 'Answered.'}</p>
          {c.reply && <p className="mt-2 break-words whitespace-pre-line">{c.reply}</p>}
        </div>
      ))}
      {!waiting && (
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="block"><span className="label">What is it about?</span>
            <select className="field" required value={kind} onChange={(e) => setKind(e.target.value as CaseKind)}>
              <option value="">Choose one</option>
              {Object.entries(CASE_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          {kind && (
            <>
              <label className="block"><span className="label">What happened? <span className="font-normal text-soft">Optional</span></span>
                <textarea className="field min-h-28" maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
              <button className="btn-plain" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
            </>
          )}
          {problem && <Notice tone="problem">{problem}</Notice>}
        </form>
      )}
      <p className="mt-4 text-[16px] text-soft">You can also write to <a className="link" href={`mailto:${support}?subject=${order.reference}`}>{support}</a>. Mention order {order.reference}.</p>
    </section>
  );
}

function Receipt({ order }: { order: OrderView }) {
  const { offer } = order;
  const rows: [string, string][] = [
    ['Order', order.reference],
    ['Date', formatDate(order.paidAt ?? order.createdAt)],
    [offer.name, formatMoney(order.amountCents, offer.currency)],
    ...(order.refundedCents > 0 ? [['Returned to you', formatMoney(order.refundedCents, offer.currency)] as [string, string]] : []),
    ['Paid', formatMoney(order.amountCents - order.refundedCents, offer.currency)],
  ];
  return (
    <section aria-labelledby="receipt" className="panel">
      <h2 id="receipt" className="title-2">Receipt</h2>
      <dl className="mt-3">
        {rows.map(([k, v], i) => <div key={k} className={`flex justify-between gap-6 border-b-2 border-stage py-2.5 ${i === rows.length - 1 ? 'font-bold' : ''}`}><dt>{k}</dt><dd className="text-right tabular-nums">{v}</dd></div>)}
      </dl>
      <p className="mt-4 text-[16px]">One payment. It does not renew. Included: a {offer.width} × {offer.height} MP4, {offer.corrections} correction within {offer.correctionHours} hours of delivery, and {offer.keepDays} days to download it.</p>
    </section>
  );
}

const LINE = 'lyric-flat text-[clamp(1.5rem,1.2rem+1.4vw,2.3rem)]';
const Done = () => <><Check size={28} strokeWidth={4} aria-hidden className="ml-3 inline-block align-[-0.12em]" /><span className="sr-only">, done</span></>;

export function Order({ initial, support, film: about }: { initial: OrderView; support: string; film?: { name: string; cover?: string } }) {
  const [order, setOrder] = useState(initial);
  const [offline, setOffline] = useState(false);
  const moving = ['awaiting_payment', 'queued', 'rendering', 'checking'].includes(order.state);
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void api<OrderView>(`/api/orders/${initial.id}`).then((o) => { setOrder(o); setOffline(false); }, () => setOffline(true));
    }, 3000);
    return () => clearInterval(t);
  }, [moving, initial.id]);
  const at = STAGES.findIndex((s) => s.state === order.state);
  const correcting = order.edition > 1;
  const paid = !['awaiting_payment', 'expired'].includes(order.state);
  const making = at >= 0 && order.state !== 'ready';
  const film = `/films/${order.projectId}?step=preview`;
  const title = order.filmDeleted && order.state === 'ready' ? 'This film was deleted' : correcting && moving ? 'Your correction is being made' : correcting && order.state === 'ready' ? 'Your corrected film is ready' : HEAD[order.state];
  const lead = making ? `You can close this page. We will email you when it is done.`
    : order.state === 'awaiting_payment' ? 'If you have paid, this page updates by itself within a minute. You do not need to pay again.'
    : order.state === 'expired' ? 'You were not charged.'
    : order.state === 'refunded' ? 'Banks usually show a refund within 5 to 10 days.'
    : order.filmDeleted ? 'Any copy you downloaded still plays. This is the record of your order.' : undefined;

  return (
    <>
      <div className="bg-stage">
        <div className={`wrap grid gap-x-16 gap-y-7 pt-6 pb-10 sm:pt-12 sm:pb-14 lg:items-center ${about ? 'lg:grid-cols-[minmax(0,1fr)_25rem]' : ''}`}>
          <div>
          <h1 className="max-w-4xl text-[clamp(2.3rem,1.5rem+4vw,5rem)]" aria-live="polite" data-testid="order-state" data-state={order.state}>{title.split(/(?<=\.) /).map((t) => <span key={t} className="block">{t} </span>)}</h1>
          {lead && <p className="mt-3 max-w-2xl text-[18px]">{lead}</p>}
          {order.downloadable && (
            <div className="mt-7">
              <InAppHint why="Downloads may not work here." />
              <a className="btn-main mt-3 min-h-16 px-8 text-[20px] max-sm:w-full" href={`/api/orders/${order.id}/download`} data-testid="download"><Download size={24} aria-hidden /> {correcting && order.state !== 'ready' ? 'Download your first film' : 'Download your film'}{order.bytes ? ` (${Math.max(1, Math.round(order.bytes / 1e6))} MB)` : ''}</a>
              {order.deletesAt && <p className="mt-5 max-w-2xl font-title text-[22px] leading-snug font-extrabold">Save a copy before {formatDay(order.deletesAt)}. We delete the film and your photos that day.</p>}
            </div>
          )}
          {(order.state === 'awaiting_payment' || order.state === 'expired') && <Link className="btn-plain mt-7" href={film}>{order.state === 'expired' ? 'Go back to your film' : 'Back to the film'}</Link>}
          </div>
          {about && (
            <Screen whole src={about.cover} className="aspect-video rounded-panel" lines={<>
              <p className="sr-only">The film for {about.name}</p>
              <div aria-hidden className={`lyric line-clamp-2 overflow-visible text-[clamp(1.75rem,1.4rem+1.2vw,2.3rem)] ${order.downloadable ? 'is-sung' : ''}`}><Words text={`For ${about.name}`} /></div>
            </>} />
          )}
        </div>
      </div>
      <div className={`wrap grid gap-x-16 gap-y-12 pt-10 pb-14 ${paid ? 'lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start' : ''}`}>
        <div className="space-y-12">
          {offline && <Notice>We lost the connection. This page keeps trying, and your order is safe.</Notice>}
          {making && (
            <div>
              <ol className="space-y-3">
                {!correcting && <li className={`${LINE} text-sung`}>Payment received<Done /></li>}
                {STAGES.map((s, i) => (
                  <li key={s.state} className={`${LINE} ${i <= at ? 'text-sung' : 'text-soft'}`} aria-current={i === at ? 'step' : undefined}>
                    {s.label}{i < at && <Done />}{i === at && <span className="ml-4"><Count /></span>}
                  </li>
                ))}
              </ol>
              <p className="mt-7 max-w-[60ch] text-[18px]" data-testid="wait">
                {order.ahead > 0 && `${order.ahead === 1 ? 'One film is' : `${order.ahead} films are`} ahead of yours. `}
                {order.waitMinutes && `It should take about ${order.waitMinutes < 90 ? `${order.waitMinutes} minutes` : `${Math.round(order.waitMinutes / 60)} hours`}. `}
                {!correcting && order.dueAt && `If it is not here by ${formatMoment(order.dueAt)}, we refund you in full.`}
              </p>
            </div>
          )}
          {order.state === 'failed' && (
            <Notice tone="problem">{correcting ? 'The correction did not finish. It has not been used up, and your first film is above.' : `Your payment went through, but the film did not finish. You do not need to pay again. A person has been told.${order.dueAt ? ` If it is not fixed by ${formatMoment(order.dueAt)}, we refund you in full.` : ''}`}</Notice>
          )}
          {order.downloadable && (
            <section>
              <h2 className="title-2">How to play it</h2>
              <p className="mt-2 max-w-[65ch]">It is a standard MP4. On an iPhone, open it from Files, tap Share, then Save Video. On a TV, use AirPlay, Chromecast or a USB stick.</p>
            </section>
          )}
          {order.correction === 'available' && (
            <section>
              <h2 className="title-2">Something not right?</h2>
              <p className="mt-2 mb-5 max-w-[65ch]">One correction is included until {formatMoment(order.correctionDeadline!)}. You can change the words, a name, the framing, the order or the music.</p>
              <Link className="btn-plain" href={`/films/${order.projectId}?step=words`}>Correct my film</Link>
            </section>
          )}
          {order.correction === 'used' && order.state === 'ready' && !order.filmDeleted && <p>Your included correction has been used.</p>}
          {paid && <Help order={order} support={support} onChange={setOrder} />}
          {!moving && !order.filmDeleted && <div className="text-soft"><DeleteFilm projectId={order.projectId} /></div>}
        </div>
        {paid && <Receipt order={order} />}
      </div>
    </>
  );
}
