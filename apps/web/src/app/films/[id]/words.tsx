'use client';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Lock, LockOpen, Pause, Play } from 'lucide-react';
import { BEATS, BEAT_SOURCE, LIMITS, TRACKS, VOICES } from '@memoryfilm/contracts';
import type { Beat, Draft, Paragraph, Settings, Track, Voice } from '@memoryfilm/contracts';
import { estimateSeconds } from '@memoryfilm/film';
import { Count } from '@/components/lyric';
import { Title } from '@/components/page';
import { Notice } from '@/components/notice';
import { api, messageOf } from '@/lib/api';
import type { Project } from './use-project';

const TITLES: Record<Beat, string> = { opening: 'Opening', moment: 'The day you remember', reflection: 'What stayed with you' };
type StoryReply = { version: number; draft: Draft; followUp: { answer: 'habit' | 'moment' | 'change'; question: string } | null; attemptsLeft: number };

/** One player for the page, so two samples never talk over each other. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const stop = () => { audio.current?.pause(); setPlaying(null); };
  const play = async (id: string, url: string) => {
    stop();
    const a = (audio.current ??= new Audio());
    a.src = url;
    a.onended = () => setPlaying(null);
    setPlaying(id);
    await a.play().catch(() => setPlaying(null));
  };
  return { playing, play, stop };
}

function Card({ p, project, busy, onAction }: { p: Paragraph; project: Project; busy: boolean; onAction: (action: string, beat: Beat) => void }) {
  const { draft, view, update } = project;
  const thumbs = new Map(view.assets.map((a) => [a.id, a.thumbUrl]));
  const set = (change: Partial<Paragraph>) => update((d) => ({ ...d, script: d.script.map((x) => (x.beat === p.beat ? { ...x, ...change } : x)) }));
  const words = p.text.trim().split(/\s+/).filter(Boolean).length;
  const linked = draft.photos.filter((x) => x.beat === p.beat);
  const used = [...new Set(p.sentences.flatMap((x) => x.sourceIds))];
  const answers = used.filter((id) => id !== 'recipient' && id !== 'creator');
  const from = (
    <>
      {answers.map((id) => <p key={id} className="whitespace-pre-line">From your answer: “{draft.answers[id]}”</p>)}
      {used.length > answers.length && <p>And the names you gave.</p>}
      {p.origin === 'edited' && <p>You changed this paragraph after it was written.</p>}
    </>
  );
  const rewrites = (
    <>
      <button className="btn-quiet" disabled={busy} onClick={() => onAction('shorter', p.beat)}>Shorter</button>
      <button className="btn-quiet" disabled={busy} onClick={() => onAction('casual', p.beat)}>More casual</button>
      <button className="btn-quiet" disabled={busy || !draft.answers[BEAT_SOURCE[p.beat]].trim()} onClick={() => onAction('own-words', p.beat)}>Use my words</button>
    </>
  );
  return (
    <article className="grid gap-x-12 gap-y-3 border-t-3 border-line py-8 first:border-t-0 first:pt-0 lg:grid-cols-[19rem_minmax(0,1fr)]" aria-label={TITLES[p.beat]}>
      <div>
        <h2 className="title-2">{TITLES[p.beat]}</h2>
        <div className="mt-3 space-y-2 text-[16px] text-soft max-lg:hidden">{from}</div>
        {linked.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">{linked.map((x) => { const u = thumbs.get(x.assetId); return u && <img key={x.assetId} src={u} alt="" className="h-14 w-auto rounded-md" />; })}</div>
        )}
      </div>
      <div>
        <textarea className="field min-h-24 text-[20px] leading-relaxed" aria-label={`Words for ${TITLES[p.beat]}`} maxLength={LIMITS.paragraphChars} value={p.text} disabled={busy}
          onChange={(e) => set({ text: e.target.value, origin: 'edited' })} />
        <div className="mt-1 flex flex-wrap items-center gap-x-5">
          <button className="btn-quiet" onClick={() => set({ locked: !p.locked })} aria-pressed={p.locked}>
            {p.locked ? <Lock size={17} aria-hidden /> : <LockOpen size={17} aria-hidden />}{p.locked ? 'Locked' : 'Lock these words'}
          </button>
          {!p.locked && <span className="flex gap-x-5 max-sm:hidden">{rewrites}</span>}
          <span className="ml-auto text-[16px] text-soft tabular-nums max-sm:hidden">{words} words</span>
        </div>
        {!p.locked && (
          <details className="sm:hidden">
            <summary className="inline-flex min-h-11 items-center text-[16px] font-bold underline decoration-current/40">Change the wording for me</summary>
            <div className="flex flex-wrap gap-x-5">{rewrites}</div>
          </details>
        )}
        <details className="lg:hidden">
          <summary className="inline-flex min-h-11 items-center text-[16px] font-bold underline decoration-current/40">Where did this come from?</summary>
          <div className="mt-1 space-y-2 rounded-field bg-tint p-4 text-[16px]">{from}</div>
        </details>
      </div>
    </article>
  );
}

export function Words({ project, heading, top, notices, demoVoice, demoStory, onNext }: {
  project: Project; heading: RefObject<HTMLHeadingElement | null>; top: ReactNode; notices: ReactNode; demoVoice: boolean; demoStory: boolean; onNext: () => void;
}) {
  const { draft, view, update, act, refresh, version, id } = project;
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [followUp, setFollowUp] = useState<StoryReply['followUp']>(null);
  const [extra, setExtra] = useState('');
  const player = usePlayer();
  const { settings } = draft;
  const script = BEATS.flatMap((b) => draft.script.filter((p) => p.beat === b));
  const answered = BEATS.some((b) => draft.answers[BEAT_SOURCE[b]].trim());
  const seconds = Math.round(estimateSeconds(draft));
  const set = (change: Partial<Settings>) => update((d) => ({ ...d, settings: { ...d.settings, ...change } }));
  const name = draft.spokenName.trim() || draft.recipientName;

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy('');
    }
  };
  const story = (action: string, beat?: Beat) => run(action, async () => {
    const reply = await act((v) => api<StoryReply>(`/api/projects/${id}/story`, { body: { version: v, action, beat } }), ['script']);
    setFollowUp(reply.followUp);
    await refresh();
  });
  const answerMore = () => {
    const key = followUp!.answer;
    update((d) => ({ ...d, answers: { ...d.answers, [key]: `${d.answers[key]} ${extra}`.trim().slice(0, LIMITS.answerChars) } }));
    setFollowUp(null);
    setExtra('');
    void story('write');
  };
  const hear = (voice: Voice) => run(`hear-${voice}`, async () => {
    for (let i = 0; i < 60; i++) {
      const reply = await api<{ state: string; url?: string }>(`/api/projects/${id}/name-sample`, { body: { voice, spokenName: name } });
      if (reply.state === 'ready') return player.play(voice, reply.url!);
      if (reply.state === 'failed') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    setProblem('We could not record that sample. Please try again in a minute.');
  });
  const make = () => run('make', async () => {
    update((d) => ({ ...d, script: d.script.map((p) => ({ ...p, approved: true })) }));
    await act(() => api<{ revisionId: string }>(`/api/projects/${id}/preview`, { body: { version: version.current } }) as Promise<{ version?: number }>);
    await refresh();
    onNext();
  });

  return (
    <>
      {top}
      <section className="wrap pt-8">
        {notices}
        <Title focus={heading} lead={script.length ? 'Check every fact, then change anything that does not sound like you.' : demoStory ? 'This site is running without a writing assistant, so the film will use your answers just as you wrote them.' : 'We turn your answers into a short script. You can change every word, and nothing is spoken until you approve it.'}>Read it the way they will hear it</Title>
        {script.length === 0 ? (
          <div className="mt-7">
            {!answered && <div className="mb-5"><Notice>Answer at least one question under Memories first.</Notice></div>}
            <div className="flex flex-wrap items-center gap-3">
              {!demoStory && <button className="btn-main" disabled={!answered || !!busy} onClick={() => void story('write')}>{busy === 'write' ? 'Writing…' : 'Write a first draft'}</button>}
              <button className={demoStory ? 'btn-main' : 'btn-plain'} disabled={!answered || !!busy} onClick={() => void story('own-words')}>Use my own words</button>
              {busy === 'write' && <Count />}
            </div>
          </div>
        ) : (
          <div className="mt-9">
            {script.map((p) => <Card key={p.beat} p={p} project={project} busy={!!busy} onAction={(a, b) => void story(a, b)} />)}
            <div className="grid gap-x-12 gap-y-3 border-t-3 border-line py-8 lg:grid-cols-[19rem_minmax(0,1fr)]">
              <div><h2 className="title-2">Last line</h2><p className="mt-3 text-[16px] text-soft">Shown and spoken exactly like this.</p></div>
              <textarea rows={1} className="field self-start text-[20px] leading-relaxed" aria-label="Last line, word for word" maxLength={LIMITS.dedicationChars} value={draft.dedication} onChange={(e) => update((d) => ({ ...d, dedication: e.target.value }))} />
            </div>
            {!demoStory && view.storyAttemptsLeft > 0 && script.some((p) => !p.locked) && (
              <button className="btn-quiet mb-4" disabled={!!busy} onClick={() => void story('write')}>{busy === 'write' ? 'Writing…' : `Write the unlocked parts again (${view.storyAttemptsLeft} left)`}</button>
            )}
          </div>
        )}
        {followUp && (
          <div className="panel mt-6 max-w-3xl">
            <label htmlFor="follow" className="mb-3 block font-title text-[22px] leading-tight font-black">{followUp.question}</label>
            <textarea id="follow" className="field min-h-24" value={extra} onChange={(e) => setExtra(e.target.value)} />
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              <button className="btn-main" disabled={!extra.trim()} onClick={answerMore}>Add this and write</button>
              <button className="btn-quiet" onClick={() => { setFollowUp(null); void story('own-words'); }}>Skip and use my own words</button>
            </div>
          </div>
        )}
        {problem && <div className="mt-5"><Notice tone="problem">{problem}</Notice></div>}
      </section>

      {script.length > 0 && (
        <>
          <div className="mt-4 bg-tint">
            <section className="wrap grid gap-x-16 gap-y-12 py-12 lg:grid-cols-2">
              <fieldset>
                <legend className="sr-only">Voice</legend>
                <h2 className="title-2" aria-hidden>Voice</h2>
                <p className="mt-1 mb-4 text-[16px]">These are computer voices, not recordings of a person.</p>
                <div className="space-y-2.5">
                  {(Object.keys(VOICES) as Voice[]).map((v) => (
                    <div key={v} className="flex items-stretch gap-2.5">
                      <label className="choice flex-1">
                        <input type="radio" name="voice" checked={settings.narration === 'voice' && settings.voice === v} onChange={() => set({ voice: v, narration: 'voice' })} />
                        <span className="leading-snug"><strong className="block">{VOICES[v].name}</strong>{VOICES[v].description}</span>
                      </label>
                      <button className="btn-plain w-[9.5rem] min-w-0 px-3 text-[16px]" disabled={!!busy || demoVoice} onClick={() => (player.playing === v ? player.stop() : void hear(v))} aria-label={player.playing === v ? 'Stop' : `Hear ${VOICES[v].name} say “${name}”`}>
                        {player.playing === v ? <Pause size={18} className="shrink-0" aria-hidden /> : <Play size={18} className="shrink-0" aria-hidden />}<span className="truncate">{busy === `hear-${v}` ? 'Recording…' : player.playing === v ? 'Stop' : `“${name}”`}</span>
                      </button>
                    </div>
                  ))}
                  <label className="choice">
                    <input type="radio" name="voice" checked={settings.narration === 'cards'} onChange={() => set({ narration: 'cards' })} />
                    <span className="leading-snug"><strong className="block">No voice</strong>Show the words on screen with music</span>
                  </label>
                </div>
                {demoVoice && <div className="mt-3"><Notice>Demo mode: no voice is installed, so narrated films have silent gaps with captions. Run <code>pnpm voices:install</code> to add one.</Notice></div>}
                {settings.narration === 'voice' && (
                  <>
                    <label className="mt-6 block">
                      <span className="label">How should the voice say “{draft.recipientName}”?</span>
                      <input className="field" maxLength={80} placeholder={draft.recipientName} value={draft.spokenName} onChange={(e) => update((d) => ({ ...d, spokenName: e.target.value }))} />
                      <span className="hint block">Spell it the way it sounds, such as “shiv-awn” for Siobhán. The captions keep your spelling.</span>
                    </label>
                    <label className="mt-3 flex min-h-11 items-center gap-3 font-bold"><input type="checkbox" className="tick" checked={settings.captions} onChange={(e) => set({ captions: e.target.checked })} />Show captions</label>
                  </>
                )}
              </fieldset>
              <fieldset>
                <legend className="sr-only">Music</legend>
                <h2 className="title-2" aria-hidden>Music</h2>
                <p className="mt-1 mb-4 text-[16px]">It gets quieter when the voice speaks.</p>
                <div className="space-y-2.5">
                  {(Object.keys(TRACKS) as Track[]).map((t) => (
                    <div key={t} className="flex items-stretch gap-2.5">
                      <label className="choice min-w-0 flex-1">
                        <input type="radio" name="music" checked={settings.music === t} onChange={() => set({ music: t })} />
                        <span className="leading-snug"><strong className="block">{TRACKS[t].name}</strong>{TRACKS[t].description}</span>
                      </label>
                      <button className="btn-plain w-14 shrink-0 px-0" aria-label={player.playing === t ? 'Stop' : `Play ${TRACKS[t].name}`} onClick={() => (player.playing === t ? player.stop() : void player.play(t, `/film/music/${t}.mp3`))}>
                        {player.playing === t ? <Pause size={20} /> : <Play size={20} />}
                      </button>
                    </div>
                  ))}
                  <label className="choice"><input type="radio" name="music" checked={settings.music === 'none'} onChange={() => set({ music: 'none' })} /><strong>No music</strong></label>
                </div>
              </fieldset>
            </section>
          </div>
          <section className="bg-stage">
            <div className="wrap flex flex-wrap items-center justify-between gap-x-10 gap-y-4 py-8">
              <p className="font-title text-[22px] leading-snug font-extrabold" data-testid="estimate">
                {seconds > 120 ? `This would run about ${seconds} seconds. Shorten a paragraph or remove photos to stay under two minutes.` : `This will run about ${seconds} seconds.`}
              </p>
              <button className="btn-main max-sm:w-full" disabled={!!busy || seconds > 150} onClick={() => void make()}>{busy === 'make' ? 'Starting…' : 'I have read every word. Make my preview.'}</button>
            </div>
          </section>
        </>
      )}
    </>
  );
}
