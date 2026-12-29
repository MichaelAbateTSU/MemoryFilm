'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Square, Volume2 } from 'lucide-react';
import { ACCEPT, checkFiles } from '@/lib/check-files';
import { keepPhoto, readStart, writeStart } from '@/lib/start';
import { setTypedName, useTypedName } from '@/lib/typed-name';
import { Words, beatsFor } from './lyric';
import type { Beat } from './lyric';

const EXAMPLE = { name: 'Mom', habit: 'put an extra plate on the table' };
/** Read off the recording in /demo/first-line.m4a, which is cut from the example film. */
const SPOKEN: Beat[] = [[100, 480], [640, 200], [860, 360], [1340, 210], [1570, 150], [1880, 460], [2380, 280], [2740, 100], [2840, 90], [2930, 310]];
const tidy = (s: string) => s.trim().replace(/[.!?…]+$/, '');

/** The visitor types on the picture, then hears or sees the line said. Nothing here leaves the browser. */
export function FirstLine() {
  const router = useRouter();
  const name = useTypedName();
  const [habit, setHabit] = useState('');
  const [picture, setPicture] = useState<{ url: string; file: File } | null>(null);
  const [problem, setProblem] = useState('');
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);

  const lines = [`${name.trim() || EXAMPLE.name}, you always`, `${tidy(habit) || EXAMPLE.habit}.`] as const;
  const own = Boolean(name.trim() || habit.trim());
  const beats = own ? beatsFor(lines.join(' ')) : SPOKEN;
  const split = lines[0].split(/\s+/).length;
  const length = beats.at(-1)![0] + beats.at(-1)![1] + 900;

  const stop = () => {
    clearTimeout(timer.current);
    audio.current?.pause();
    setPlaying(false);
  };
  const run = () => {
    clearTimeout(timer.current);
    setPlaying(true);
    timer.current = setTimeout(() => setPlaying(false), length);
  };
  const play = () => {
    touched.current = true;
    setNote(own ? 'Silent for now. In your film, a voice says it.' : '');
    if (own) return run();
    const a = (audio.current ??= new Audio('/demo/first-line.m4a'));
    a.currentTime = 0;
    a.play().then(run, run);
  };
  const edit = () => {
    touched.current = true;
    if (playing) stop();
  };

  useEffect(() => {
    const saved = readStart();
    if (saved.recipientName) setTypedName(saved.recipientName);
    if (saved.habit) setHabit(saved.habit.replace(/^you always /i, '').replace(/\.$/, ''));
    // Shows once, without sound, what the words are going to do.
    const hello = setTimeout(() => { if (!touched.current && !saved.recipientName && !saved.habit) run(); }, 900);
    return () => { clearTimeout(hello); clearTimeout(timer.current); audio.current?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);

  const choose = (list: FileList | null) => {
    if (!list?.length) return;
    touched.current = true;
    const { good, problems } = checkFiles([list[0]!], 1);
    setProblem(problems[0] ?? '');
    if (good[0]) setPicture({ url: URL.createObjectURL(good[0]), file: good[0] });
  };
  const start = () => {
    writeStart({ ...readStart(), recipientName: name.trim(), habit: tidy(habit) ? `You always ${tidy(habit)}.` : '' });
    keepPhoto(picture?.file ?? null);
    router.push('/create');
  };
  const size = picture ? 'text-[clamp(1.45rem,1.1rem+1.6vw,2.6rem)]' : habit.length > 48 ? 'text-[clamp(1.45rem,0.9rem+2.6vw,3.2rem)]' : 'text-[clamp(1.75rem,0.9rem+4vw,4.6rem)]';

  return (
    <form onSubmit={(e) => { e.preventDefault(); start(); }}>
      <div className="relative flex h-[clamp(16rem,42svh,42rem)] items-end overflow-hidden bg-night" data-testid="first-frame">
        {picture && <img src={picture.url} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-3xl" />}
        <img src={picture?.url ?? '/art/the-extra-plate.webp'} alt={picture ? 'Your photo' : 'A drawing of a table set for three, with one extra plate.'} width={1280} height={853} fetchPriority="high" className={`absolute inset-0 size-full ${picture ? 'object-contain object-top' : 'object-cover object-[50%_78%]'}`}
          onError={() => { if (picture) { setPicture(null); setProblem('This browser cannot show that photo here. It will still work in your film.'); } }} />
        <button type="button" onClick={() => picker.current?.click()} className="btn absolute top-3 right-3 min-h-11 bg-white px-4 text-[16px] text-ink hover:bg-ink hover:text-white sm:right-8">
          <ImagePlus size={19} aria-hidden />{picture ? 'Change the photo' : 'Use my photo'}
        </button>
        <input ref={picker} type="file" accept={ACCEPT} className="hidden" data-testid="first-photo" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        <div className={`on-dark lyric wrap relative pb-5 sm:pb-8 ${size}`}>
          <div className={playing ? 'opacity-0' : ''}>
            <div>
              <label className="sr-only" htmlFor="first-name">What you call them</label>
              <span className="blank-line max-w-full align-top"><span aria-hidden className="mirror">{name || EXAMPLE.name}</span><input id="first-name" className="blank" maxLength={40} placeholder={EXAMPLE.name} autoComplete="off" value={name} onFocus={edit} onChange={(e) => { edit(); setTypedName(e.target.value); }} /></span>, you always
            </div>
            <label className="sr-only" htmlFor="first-habit">A little thing they always do</label>
            <span className="blank-line float-right max-w-full text-right"><span aria-hidden className="mirror">{habit || EXAMPLE.habit}</span><textarea id="first-habit" aria-describedby="first-hint" className="blank resize-none overflow-hidden text-right" maxLength={90} placeholder={EXAMPLE.habit} autoComplete="off" value={habit} onFocus={edit}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); start(); } }}
              onChange={(e) => { edit(); setHabit(e.target.value.replace(/\n/g, ' ')); }} /></span>
          </div>
          <div aria-hidden data-testid="first-line" className={`wrap pointer-events-none absolute inset-x-0 bottom-5 sm:bottom-8 ${playing ? 'is-playing' : 'opacity-0'}`}>
            <div><Words text={lines[0]} beats={beats.slice(0, split)} /></div>
            <div className="text-right"><Words text={lines[1].slice(0, -1)} beats={beats.slice(split)} /></div>
          </div>
        </div>
      </div>
      <div className="wrap flex flex-wrap items-center gap-x-5 gap-y-3 py-3 sm:gap-x-7 sm:py-5">
        <button type="button" className="btn-plain min-w-32 px-5" onClick={() => (playing ? stop() : play())}>
          {playing ? <Square size={18} fill="currentColor" aria-hidden /> : <Volume2 size={21} aria-hidden />}{playing ? 'Stop' : own ? 'Play it' : 'Hear it'}
        </button>
        <p id="first-hint" aria-live="polite" className="text-[16px] max-sm:order-first max-sm:w-full sm:mr-auto">{problem || note || 'Tap the words to type your own.'}</p>
        <p className="text-[18px] leading-snug font-bold whitespace-nowrap max-sm:hidden">Free to watch.<br />$10 to keep.</p>
        <button className="btn-main px-7 text-[18px] whitespace-nowrap max-sm:flex-1 max-sm:px-3">Make this film</button>
        <p className="w-full text-center font-bold sm:hidden">Free to watch. $10 to keep.</p>
      </div>
    </form>
  );
}
