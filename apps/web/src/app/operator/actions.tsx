'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OperatorAction } from '@memoryfilm/contracts';
import { Notice } from '@/components/notice';
import { api, formatMoney, messageOf } from '@/lib/api';

function useAct(orderId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (action: OperatorAction) => {
    setBusy(true);
    setProblem('');
    try {
      await api(`/api/operator/orders/${orderId}`, { body: action });
      router.refresh();
      return true;
    } catch (e) {
      setProblem(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, act };
}

export function Actions({ id, reference, retry, left, returned, grant }: { id: string; reference: string; retry: boolean; left: number; returned: number; grant: boolean }) {
  const { busy, problem, act } = useAct(id);
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState((left / 100).toFixed(2));
  const cents = Math.round(Number(amount) * 100);
  return (
    <div className="flex flex-wrap gap-x-4">
      {retry && <button className="btn-quiet" disabled={busy} onClick={() => void act({ action: 'retry' })}>Retry</button>}
      {grant && <button className="btn-quiet" disabled={busy} onClick={() => void act({ action: 'grant_correction' })}>Give a correction</button>}
      {left > 0 && <button className="btn-quiet" disabled={busy} onClick={() => dialog.current?.showModal()}>Refund</button>}
      <button className="btn-quiet" disabled={busy} onClick={() => void act({ action: 'resolve_alerts' })}>Clear alerts</button>
      {problem && <p role="alert" className="w-full text-alarm">{problem}</p>}
      {left > 0 && (
        <dialog ref={dialog} aria-label={`Refund ${reference}`} className="m-auto w-[min(92vw,26rem)] rounded-panel bg-white p-6 text-ink">
          <form onSubmit={(e) => { e.preventDefault(); void act({ action: 'refund', cents, seen: returned }).then((ok) => { if (ok) dialog.current?.close(); }); }}>
            <h2 className="title-2">Refund {reference}</h2>
            <label className="mt-4 block"><span className="label">Amount in dollars, up to {formatMoney(left)}</span>
              <input className="field" inputMode="decimal" pattern="\d+(\.\d{1,2})?" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <p className="hint">{cents >= left ? 'A full refund ends downloads and stops any render.' : 'A partial refund leaves the film available.'} It cannot be undone.</p>
            {problem && <div className="mt-3"><Notice tone="problem">{problem}</Notice></div>}
            <div className="mt-5 flex gap-3">
              <button className="btn-alarm" disabled={busy || !(cents > 0 && cents <= left)}>{busy ? 'Refunding…' : `Refund ${cents > 0 ? formatMoney(cents) : ''}`}</button>
              <button type="button" className="btn-plain" onClick={() => dialog.current?.close()}>Cancel</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}

export function Answer({ orderId, number }: { orderId: string; number: number }) {
  const { busy, problem, act } = useAct(orderId);
  const [reply, setReply] = useState('');
  return (
    <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void act({ action: 'answer', number, reply }); }}>
      <label className="block"><span className="label">Your answer. It is emailed and shown on their order.</span>
        <textarea className="field min-h-24" required maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} /></label>
      {problem && <Notice tone="problem">{problem}</Notice>}
      <button className="btn-plain" disabled={busy || !reply.trim()}>{busy ? 'Sending…' : 'Send answer'}</button>
    </form>
  );
}

export function Unlock({ enrolled }: { enrolled: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!enrolled) return <Notice>This account has no authenticator key yet. On the server, run <code className="font-mono text-[16px]">pnpm operator:enroll your@email</code>, add the key to an authenticator app, and reload this page.</Notice>;
  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api('/api/operator/unlock', { body: { code } });
      router.refresh();
    } catch (e) {
      setProblem(messageOf(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <label className="block"><span className="label">Code from your authenticator app</span>
        <input className="field max-w-56 text-3xl font-bold tracking-[0.25em] tabular-nums" name="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
      {problem && <Notice tone="problem">{problem}</Notice>}
      <button className="btn-main" disabled={busy}>{busy ? 'Checking…' : 'Open orders'}</button>
    </form>
  );
}
