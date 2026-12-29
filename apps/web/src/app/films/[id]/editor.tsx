'use client';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import type { ProjectView } from '@memoryfilm/contracts';
import { Notice } from '@/components/notice';
import { DeleteFilm } from '@/components/delete-film';
import { formatDay, formatMoment } from '@/lib/api';
import { useUploads } from '@/lib/uploads';
import { Memories } from './memories';
import { Photos } from './photos';
import { Preview } from './preview';
import { STEPS } from './steps';
import type { Step } from './steps';
import { useProject } from './use-project';
import { Words } from './words';

const SAVE_LABEL = { saved: 'Saved', pending: 'Saving soon…', saving: 'Saving…', offline: 'Not saved. Trying again…' };

export function Editor(props: { initial: ProjectView; start: Step; demoVoice: boolean; demoStory: boolean; demoPayments: boolean }) {
  const project = useProject(props.initial);
  const [step, setStep] = useState<Step>(props.start);
  const heading = useRef<HTMLHeadingElement>(null);
  const { draft, view, save } = project;

  const go = (next: Step) => {
    flushSync(() => setStep(next));
    window.history.replaceState(null, '', `?step=${next}`);
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  };

  // Poll only while the server is working on something.
  const working = view.assets.some((a) => a.state === 'uploaded') || view.revision?.state === 'preparing';
  const { refresh } = project;
  // Each finished upload changes what the server knows, whichever step is open.
  const uploads = useUploads();
  const finished = draft.photos.filter((p) => uploads.get(p.assetId)?.state === 'done').length;
  useEffect(() => { void refresh().catch(() => undefined); }, [finished, refresh]);
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => void refresh().catch(() => undefined), 1500);
    return () => clearInterval(t);
  }, [working, refresh]);

  const at = STEPS.findIndex((s) => s.id === step);
  const top = (
    <div className="bg-stage">
      <div className="wrap flex flex-wrap items-end justify-between gap-x-10 pt-1 pb-3">
        <nav aria-label="Steps" className="order-2 -ml-1 flex w-full flex-wrap gap-x-[clamp(0.7rem,3.2vw,2.4rem)] sm:order-1 sm:w-auto">
          {STEPS.map((s, i) => (
            <button key={s.id} onClick={() => go(s.id)} aria-current={step === s.id ? 'step' : undefined}
              className={`lyric-flat min-h-12 rounded-lg px-1 text-[clamp(1.1rem,0.8rem+1.6vw,1.75rem)] decoration-3 underline-offset-8 hover:underline ${step === s.id ? 'underline' : ''} ${i <= at ? 'is-sung' : ''}`}>
              <span className="word" data-word={s.label}>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="order-1 flex w-full items-baseline justify-between gap-x-6 sm:order-2 sm:w-auto sm:pb-2.5">
          <p className="max-w-[22ch] min-w-0 truncate font-bold">For {draft.recipientName || '…'}</p>
          <p aria-live="polite" className={`shrink-0 text-[16px] ${save === 'offline' ? 'rounded-md bg-ink px-2 font-bold text-white' : ''}`} data-testid="save-state">{SAVE_LABEL[save]}</p>
        </div>
      </div>
    </div>
  );
  const notices = (project.notice || view.correction) && (
    <div className="mb-7 space-y-3">
      {project.notice && <Notice>{project.notice} <button className="font-bold underline" onClick={() => project.setNotice('')}>OK</button></Notice>}
      {view.correction && <Notice>You are correcting a finished film. Change anything except the set of photos, then send it by {formatMoment(view.correction.deadline)}. Your first film stays available.</Notice>}
    </div>
  );

  return (
    <>
      {step === 'photos' && <Photos project={project} heading={heading} top={top} notices={notices} onNext={() => go('memories')} />}
      {step === 'memories' && <Memories project={project} heading={heading} top={top} notices={notices} onNext={() => go('words')} />}
      {step === 'words' && <Words project={project} heading={heading} top={top} notices={notices} demoVoice={props.demoVoice} demoStory={props.demoStory} onNext={() => go('preview')} />}
      {step === 'preview' && <Preview project={project} heading={heading} top={top} notices={notices} demoVoice={props.demoVoice} demoPayments={props.demoPayments} onBack={() => go('words')} />}
      <div className="wrap">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-6 text-[16px] text-soft">
          <p>We delete this film and its photos on {formatDay(view.expiresAt)}{view.orderId ? '' : ' unless you keep working on it'}.</p>
          <span className="flex flex-wrap items-center gap-x-5">
            {view.orderId && <Link className="btn-quiet" href={`/orders/${view.orderId}`}>See your order</Link>}
            <DeleteFilm projectId={project.id} />
          </span>
        </div>
      </div>
    </>
  );
}
