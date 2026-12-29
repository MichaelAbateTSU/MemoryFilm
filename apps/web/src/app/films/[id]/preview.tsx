'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { OFFER } from '@memoryfilm/contracts';
import type { OfferView, PreviewView } from '@memoryfilm/contracts';
import { Count } from '@/components/lyric';
import { Title } from '@/components/page';
import { Notice } from '@/components/notice';
import { api, formatMoment, formatMoney, messageOf } from '@/lib/api';
import type { Project } from './use-project';

const Theater = dynamic(() => import('./theater').then((m) => m.Theater), { ssr: false, loading: () => <div className="aspect-video w-full bg-black sm:rounded-panel" /> });

export function Preview({ project, heading, top, notices, demoVoice, demoPayments, onBack }: {
  project: Project; heading: RefObject<HTMLHeadingElement | null>; top: ReactNode; notices: ReactNode; demoVoice: boolean; demoPayments: boolean; onBack: () => void;
}) {
  const { id, view, save, act, refresh, version } = project;
  const router = useRouter();
  const [film, setFilm] = useState<{ key: string; data: PreviewView & { offer: OfferView } } | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const { revision, correction } = view;
  const current = revision !== null && revision.version === version.current && save === 'saved';
  const key = revision?.state === 'ready' ? revision.manifestDigest : null;

  const load = useCallback(async (digest: string) => {
    try {
      setFilm({ key: digest, data: await api<PreviewView & { offer: OfferView }>(`/api/projects/${id}/preview`) });
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, [id]);
  useEffect(() => { if (key && film?.key !== key) void load(key); }, [key, film?.key, load]);

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(messageOf(e));
      setBusy('');
    }
  };
  const updatePreview = () => run('update', async () => {
    await act((v) => api(`/api/projects/${id}/preview`, { body: { version: v } }) as Promise<{ version?: number }>);
    await refresh();
    setBusy('');
  });
  const pay = () => run('pay', async () => {
    const ref = sessionStorage.getItem('mf-ref') ?? undefined;
    const { url } = await api<{ url: string }>(`/api/projects/${id}/checkout`, { body: { revisionId: revision!.id, manifestDigest: revision!.manifestDigest, ref } });
    window.location.assign(url);
  });
  const correct = () => run('correct', async () => {
    await api(`/api/orders/${correction!.orderId}/correction`, { body: { revisionId: revision!.id } });
    router.push(`/orders/${correction!.orderId}`);
  });

  if (!revision)
    return (
      <>
        {top}
        <section className="wrap pt-8 pb-10">
          {notices}
          <Title focus={heading} lead="Finish your words first. The preview is built from them.">There is no film yet</Title>
          <button className="btn-main mt-7" onClick={onBack}>Go to the words</button>
        </section>
      </>
    );

  const preparing = revision.state === 'preparing';
  const ready = revision.state === 'ready' && current;
  const title = preparing ? 'Making your preview' : revision.state === 'failed' ? 'This preview did not finish' : 'Watch it all the way through';
  const wait = film?.data.offer.waitMinutes ?? 0;
  const line = wait <= 15 ? 'It is usually ready within minutes, and we email you.' : `We are busy. It should take about ${wait < 90 ? `${wait} minutes` : `${Math.round(wait / 60)} hours`}, and we email you.`;
  const price = formatMoney(OFFER.priceCents, OFFER.currency).replace('.00', '');
  const offered = (ready || film) && !(view.orderId && !correction);
  return (
    <>
      {top}
      <div className="bg-night text-white">
        <div className="on-dark mx-auto max-w-[72rem] pt-6 sm:px-8 sm:pt-8 lg:max-w-[clamp(46rem,calc((100svh_-_25rem)*1.78),72rem)]">
          <h1 ref={heading} tabIndex={-1} className="flex flex-wrap items-center gap-x-4 px-5 text-[clamp(1.5rem,1.2rem+1.3vw,2.2rem)] sm:px-0">{title}{preparing && <Count />}</h1>
          <div className="mt-4 pb-6 sm:mt-6 sm:pb-9">
            {film ? <Theater key={film.key} film={film.data} projectId={id} /> : <div className="flex aspect-video w-full items-center justify-center bg-black p-6 text-center text-lg sm:rounded-panel">{revision.state === 'failed' ? 'No preview' : 'Your film will appear here.'}</div>}
          </div>
        </div>
      </div>
      {offered && (correction ? (
        <section className="bg-tint">
          <div className="wrap grid items-center gap-x-12 gap-y-5 py-9 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div><h2 className="title-2">Send your correction</h2>
              <p className="mt-2 max-w-[65ch]">Your order includes one. Send it by {formatMoment(correction.deadline)}. It costs nothing, and your first film stays available until the new one is ready.</p></div>
            <button className="btn-main" disabled={!ready || !!busy} onClick={() => void correct()}>{busy === 'correct' ? 'Sending…' : 'Send this correction'}</button>
          </div>
        </section>
      ) : (
        <section className="bg-stage" data-testid="offer">
          <div className="wrap grid items-center gap-x-14 gap-y-6 py-8 sm:py-10 lg:grid-cols-[auto_minmax(0,1fr)_23rem]">
            <div className="flex items-end justify-between gap-6 lg:block">
              <h2 className="title-2">Keep this film</h2>
              <p className="font-title text-[clamp(3.5rem,2.5rem+4vw,6rem)] leading-[0.95] font-black text-sung">{price}</p>
            </div>
            <ul className="space-y-1.5">
              {['A 1080p MP4 without the watermark', `One correction within ${OFFER.correctionHours} hours of delivery`, `${OFFER.keepDays} days to download it`, `Your money back if it is not here in ${OFFER.deliverHours} hours`].map((x) => <li key={x} className="flex gap-2.5"><Check size={22} strokeWidth={3.5} aria-hidden className="mt-0.5 shrink-0 text-sung" />{x}</li>)}
            </ul>
            <div>
              <button className="btn-main min-h-15 w-full text-[18px]" disabled={!ready || !!busy} onClick={() => void pay()}>{busy === 'pay' ? 'Opening checkout…' : `Pay ${price} for this film`}</button>
              <p className="mt-4 text-[16px]">One payment, not a subscription. {film?.data.offer.open === false ? 'New orders are paused right now, so the button may ask you to come back later.' : line} By paying you agree to the <Link href="/terms" target="_blank" className="link">terms and refunds</Link>.</p>
              {demoPayments && <p className="mt-2 text-[16px] font-bold">Demo mode: no real payment is taken.</p>}
            </div>
          </div>
        </section>
      ))}
      <section className="wrap pt-8 pb-4">
        {notices}
        <div className="max-w-3xl space-y-3" aria-live="polite">
          {preparing && <Notice>We are recording the narration and timing each photo to it. This usually takes less than a minute. You can leave this page and come back.</Notice>}
          {revision.state === 'failed' && current && <Notice tone="problem">{revision.problem}</Notice>}
          {!preparing && !current && save === 'saved' && <Notice>You changed the film after this preview was made. Update it to see and hear the changes.</Notice>}
          {demoVoice && film?.data.manifest.speech?.demo && <Notice>Demo mode: the narration is silent because no voice is installed.</Notice>}
          {problem && <Notice tone="problem">{problem}</Notice>}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {!preparing && (!current || revision.state === 'failed') && (
            <button className="btn-main" disabled={!!busy || save !== 'saved'} onClick={() => void updatePreview()}>{busy === 'update' ? 'Starting…' : save === 'saved' ? 'Update the preview' : 'Saving your changes…'}</button>
          )}
          <button className="btn-plain" onClick={onBack}>Change the words, voice or music</button>
        </div>
      </section>
    </>
  );
}
