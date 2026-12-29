'use client';
import { useState } from 'react';
import { Notice } from '@/components/notice';
import { api, messageOf } from '@/lib/api';

export function DemoPay({ session }: { session: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const pay = async () => {
    setBusy(true);
    try {
      window.location.assign((await api<{ url: string }>(`/api/demo-checkout/${session}`, { method: 'POST' })).url);
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      {problem && <Notice tone="problem">{problem}</Notice>}
      <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
        <button className="btn-main max-sm:w-full" disabled={busy} onClick={() => void pay()}>{busy ? 'Paying…' : 'Pretend to pay'}</button>
        <button className="btn-quiet" onClick={() => window.history.back()}>Go back without paying</button>
      </div>
    </div>
  );
}
