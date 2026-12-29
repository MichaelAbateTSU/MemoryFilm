'use client';
import { useState } from 'react';
import { api, messageOf } from '@/lib/api';
import Link from 'next/link';
import { Notice } from './notice';

/** A typed code keeps the customer, and the photos they picked, in this tab. */
export function SignInForm({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [adult, setAdult] = useState(false);
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const send = () => run(async () => {
    const res = await api<{ demoCode: string | null }>('/api/auth/code', { body: { email } });
    setDemoCode(res.demoCode);
    setSent(true);
  });

  if (!sent)
    return (
      <form key="email" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="block">
          <span className="label">Your email</span>
          <input className="field" type="email" name="email" autoComplete="email" spellCheck={false} autoCapitalize="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex min-h-11 items-start gap-3">
          <input type="checkbox" required checked={adult} onChange={(e) => setAdult(e.target.checked)} className="tick mt-0.5" />
          <span>I am 18 or older, and I agree to the <Link href="/terms" target="_blank" className="link">terms</Link> and <Link href="/privacy" target="_blank" className="link">privacy page</Link>.</span>
        </label>
        {problem && <Notice tone="problem">{problem}</Notice>}
        <button className="btn-main max-sm:w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a code'}</button>
        <p className="text-[16px]">There is no password. We only write to you about your films.</p>
      </form>
    );
  return (
    <form key="code" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/api/auth/verify', { body: { email, code, adult: true } }); onDone(); }); }}>
      <label className="block">
        <span className="label break-words">Enter the code we sent to {email}</span>
        <input name="code" className="field max-w-56 text-3xl tracking-[0.25em] tabular-nums" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </label>
      <p className="text-[16px]">It can take a minute. Check your spam folder too. The code works for 15 minutes.</p>
      {demoCode && <Notice>Demo mode: no email was sent. Your code is <strong data-testid="demo-code">{demoCode}</strong>.</Notice>}
      {problem && <Notice tone="problem">{problem}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-main max-sm:w-full" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        <button type="button" className="btn-quiet" disabled={busy} onClick={() => { setSent(false); setCode(''); }}>Use another email or get a new code</button>
      </div>
    </form>
  );
}
