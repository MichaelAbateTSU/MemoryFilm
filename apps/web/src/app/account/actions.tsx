'use client';
import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Notice } from '@/components/notice';
import { api, messageOf } from '@/lib/api';

export function AccountActions({ email }: { email: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const leave = async (path: string, body?: unknown) => {
    setBusy(true);
    setProblem('');
    try {
      await api(path, { method: 'POST', body });
      window.location.assign('/');
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <>
      <p className="mt-5"><a className="btn-plain" href="/api/account/export"><Download size={18} aria-hidden /> Download my data</a></p>
      <h2 className="title-2 mt-12">Sign out or leave</h2>
      {problem && !dialog.current?.open && <div className="mt-4"><Notice tone="problem">{problem}</Notice></div>}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <button className="btn-plain" disabled={busy} onClick={() => void leave('/api/auth/signout')}>Sign out</button>
        <button className="btn-quiet" disabled={busy} onClick={() => void leave('/api/auth/signout-all')}>Sign out on every device</button>
        <button className="btn-quiet text-alarm" onClick={() => { setProblem(''); dialog.current?.showModal(); }}>Close my account</button>
      </div>
      <dialog ref={dialog} aria-labelledby="close-title" className="m-auto w-[min(92vw,32rem)] rounded-panel bg-white p-6 text-ink sm:p-8">
        <form onSubmit={(e) => { e.preventDefault(); void leave('/api/account/close', { email: typed }); }}>
          <h2 id="close-title" className="title-2">Close your account?</h2>
          <p className="mt-3">This deletes every film, photo and message, and removes your email address. It cannot be undone. We keep the amounts and dates of past orders for our accounts, without your name or email.</p>
          <label className="mt-5 block"><span className="label break-words">Type {email} to confirm</span>
            <input className="field" type="email" autoComplete="off" spellCheck={false} required value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          {problem && <div className="mt-4"><Notice tone="problem">{problem}</Notice></div>}
          <div className="mt-6 flex flex-wrap gap-3">
            <button className="btn-alarm" disabled={busy || typed.trim().toLowerCase() !== email}>{busy ? 'Closing…' : 'Close my account'}</button>
            <button type="button" className="btn-plain" onClick={() => dialog.current?.close()}>Keep it</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
