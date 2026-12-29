'use client';
import { useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { Notice } from './notice';

export function DeleteFilm({ projectId }: { projectId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const remove = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api(`/api/projects/${projectId}`, { method: 'DELETE' });
      window.location.assign('/films');
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <>
      <button className="btn-quiet" onClick={() => dialog.current?.showModal()}>Delete this film</button>
      <dialog ref={dialog} className="m-auto w-[min(92vw,30rem)] rounded-panel bg-white p-6 sm:p-8 text-ink" aria-labelledby="delete-title">
        <h2 id="delete-title" className="mb-3 text-2xl">Delete this film?</h2>
        <p className="mb-5 text-base">This removes your photos, your words, the narration and any finished film from our storage. It cannot be undone. The record of any order stays in your account. Files you have already downloaded are yours to keep.</p>
        {problem && <div className="mb-4"><Notice tone="problem">{problem}</Notice></div>}
        <div className="flex flex-wrap gap-3">
          <button className="btn-alarm" disabled={busy} onClick={() => void remove()}>{busy ? 'Deleting…' : 'Delete everything'}</button>
          <button className="btn-plain" onClick={() => dialog.current?.close()}>Keep it</button>
        </div>
      </dialog>
    </>
  );
}
