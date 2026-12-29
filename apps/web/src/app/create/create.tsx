'use client';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ImagePlus, X } from 'lucide-react';
import Link from 'next/link';
import { LIMITS } from '@memoryfilm/contracts';
import { SignInForm } from '@/components/sign-in-form';
import { Count, Words } from '@/components/lyric';
import { Stage, Title } from '@/components/page';
import { Screen } from '@/components/screen';
import { InAppHint } from '@/components/in-app-hint';
import { Notice } from '@/components/notice';
import { api, messageOf } from '@/lib/api';
import { ACCEPT, checkFiles } from '@/lib/check-files';
import { EMPTY_START, SAVED, readStart, takePhoto, writeStart } from '@/lib/start';
import type { Start } from '@/lib/start';
import { startUploads } from '@/lib/uploads';

function useObjectUrl(file?: File) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) return setUrl(undefined);
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

function LocalThumb({ file, index, onRemove }: { file: File; index: number; onRemove: () => void }) {
  const url = useObjectUrl(file);
  const [readable, setReadable] = useState(true);
  return (
    <li className="relative aspect-square overflow-hidden rounded-field bg-line">
      {readable ? (
        <img src={url} alt={file.name} className="size-full object-cover" onError={() => setReadable(false)} />
      ) : (
        <span className="flex size-full items-end p-2 text-[16px] leading-tight break-all text-soft">{file.name}</span>
      )}
      <span className="absolute top-1.5 left-1.5 rounded-md bg-ink px-1.5 text-[16px] font-bold text-white">{index + 1}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${file.name}`} className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5">
        <span className="rounded-md bg-ink p-1 text-white"><X size={14} /></span>
      </button>
    </li>
  );
}

export function Create({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<'who' | 'photos' | 'signin'>('who');
  const [who, setWho] = useState<Start>(EMPTY_START);
  const [files, setFiles] = useState<File[]>([]);
  const [permission, setPermission] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  /** Kept across retries, so a failed upload request does not start a second film. */
  const created = useRef<{ id: string; version: number } | null>(null);

  useEffect(() => {
    setWho(readStart());
    const first = takePhoto();
    if (first) setFiles((f) => [first, ...f]);
  }, []);
  const set = (change: Partial<Start>) => {
    const next = { ...who, ...change };
    setWho(next);
    writeStart(next);
  };
  const go = (next: typeof step) => {
    // Drawn before moving focus, so a fast typist never loses the field they just reached.
    flushSync(() => setStep(next));
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  };
  const add = (list: FileList | null) => {
    if (!list) return;
    const { good, problems } = checkFiles([...list], LIMITS.maxPhotos - files.length, files.reduce((n, f) => n + f.size, 0));
    setFiles([...files, ...good]);
    setNotes(problems);
  };

  const create = async () => {
    setBusy(true);
    setProblem('');
    try {
      created.current ??= await api<{ id: string; version: number }>('/api/projects', { body: { ...who, permission: true } });
      const { id, version } = created.current;
      sessionStorage.removeItem(SAVED);
      if (files.length) {
        const { tickets } = await api<{ tickets: Parameters<typeof startUploads>[2] }>(`/api/projects/${id}/uploads`, {
          body: { version, files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })) },
        });
        startUploads(id, files, tickets);
      }
      router.push(`/films/${id}?step=photos`);
      // The header was drawn before sign-in.
      router.refresh();
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  };

  const HEAD = {
    who: ['Who is the film for?', 'Nothing is saved until you add photos.'],
    photos: [`Choose ${LIMITS.minPhotos} to ${LIMITS.maxPhotos} photos`, `Pick the ones you would show someone who never met ${who.recipientName || 'them'}. Old scans are welcome.`],
    signin: ['Where should we save it?', `${files.length === 1 ? 'Your photo is' : `Your ${files.length} photos are`} waiting in this tab. Your email is how you get back to the film from any device.`],
  } as const;

  const first = useObjectUrl(files[0]);
  const name = who.recipientName.trim() || 'someone';
  const said = who.habit ? [`${who.recipientName.trim() ? `${name}, you` : 'You'} always`, who.habit.replace(/^You always /, '')] as const : null;
  const screen = (
    <Screen src={first ?? '/art/rosa-in-the-garden.webp'} whole={!!first} position={first ? undefined : '50% 35%'} className="aspect-square rounded-panel" lines={
      <div aria-hidden className={`lyric ${said && who.habit.length > 50 ? 'text-[26px]' : 'text-[clamp(1.6rem,1.2rem+1.5vw,2.6rem)]'}`}>
        <div className="is-sung"><Words text={said ? said[0] : 'A film for'} /></div><div className="text-right"><Words text={said ? said[1] : `${name}.`} /></div>
      </div>
    } />
  );

  return (
    <Stage aside={screen}>
      <Title focus={heading} lead={HEAD[step][1]}>{HEAD[step][0]}</Title>
      <div className="mt-8">
        {step === 'who' && (
          <form onSubmit={(e) => { e.preventDefault(); go('photos'); }} className="space-y-7">
            {who.habit && (
              <div>
                <div className="mb-4 lg:hidden">{screen}</div>
                <p data-testid="kept-line" className="sr-only">{who.habit}</p>
                <p><strong>Your first line is kept.</strong> You can change it later.</p>
              </div>
            )}
            <label className="block">
              <span className="label">What do you call them?</span>
              <input className="field" name="recipient" autoComplete="off" required maxLength={60} placeholder="For example, Mom" value={who.recipientName} onChange={(e) => set({ recipientName: e.target.value })} />
              <span className="hint block">We use this in the film exactly as you type it.</span>
            </label>
            <label className="block">
              <span className="label">Who is it from? <span className="font-normal">Optional</span></span>
              <input className="field" name="from" autoComplete="off" maxLength={60} placeholder="For example, Dani" value={who.creatorName} onChange={(e) => set({ creatorName: e.target.value })} />
            </label>
            <fieldset>
              <legend className="label">Who is speaking?</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {([['I', 'Just me', '“I remember…”'], ['we', 'All of us', '“We remember…”']] as const).map(([value, label, example]) => (
                  <label key={value} className="choice">
                    <input type="radio" name="pov" checked={who.pov === value} onChange={() => set({ pov: value })} />
                    <span className="leading-snug"><strong className="block">{label}</strong>{example}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="btn-main max-sm:w-full">Next: choose photos</button>
          </form>
        )}

        {step === 'photos' && (
          <div className="space-y-6">
            <InAppHint why="Choosing photos may not work here." />
            <label className="flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-panel border-3 border-dashed border-ink bg-white p-6 text-center transition-colors focus-within:outline-4 focus-within:outline-offset-3 focus-within:outline-ink hover:bg-tint"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
              <ImagePlus aria-hidden size={32} className="text-sung" />
              <span className="font-title text-[22px] font-black">{files.length ? 'Add more photos' : 'Choose photos'}</span>
              <span className="text-[16px]">JPEG, PNG, WebP or HEIC. Up to 20 MB each, 300 MB in total.</span>
              <input type="file" multiple accept={ACCEPT} className="sr-only" data-testid="local-files" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </label>
            {notes.map((n) => <Notice key={n} tone="problem">{n}</Notice>)}
            {files.length > 0 && (
              <>
                <p aria-live="polite" className="font-title text-[22px] font-black">{files.length} chosen{files.length < LIMITS.minPhotos ? `. Add ${LIMITS.minPhotos - files.length} more, now or later.` : '.'}</p>
                <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {files.map((f, i) => <LocalThumb key={`${f.name}-${f.size}-${f.lastModified}-${i}`} file={f} index={i} onRemove={() => setFiles(files.filter((_, x) => x !== i))} />)}
                </ul>
                <p className="text-[16px]">These are still only on this device. If you refresh the page now, you will need to choose them again.</p>
              </>
            )}
            <p className="text-[16px]">When you continue, your photos go to our private storage. Only you can open them, and no AI service receives them. We delete an unfinished film after 7 quiet days. You can delete it sooner. <Link href="/privacy" target="_blank" className="link">Privacy</Link></p>
            <label className="flex min-h-11 items-start gap-3 font-bold">
              <input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} className="tick" />
              I have permission to use these photos and stories.
            </label>
            {problem && <Notice tone="problem">{problem}</Notice>}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <button className="btn-main max-sm:w-full" disabled={!permission || files.length === 0 || busy} onClick={() => (signedIn ? void create() : go('signin'))}>{busy ? 'Starting…' : 'Upload and continue'}</button>
              <button className="btn-quiet" onClick={() => go('who')}>Back</button>
              {files.length > 0 && !permission && <span className="text-[16px]">Tick the permission box to continue.</span>}
            </div>
          </div>
        )}

        {step === 'signin' && (
          <div className="space-y-6">
            <SignInForm onDone={() => void create()} />
            {busy && <Notice>Starting your film… <Count /></Notice>}
            {problem && (
              <Notice tone="problem">
                {problem} <button className="font-bold underline" onClick={() => void create()}>Try again</button>
              </Notice>
            )}
            <button className="btn-quiet" disabled={busy} onClick={() => go('photos')}>Back to the photos</button>
          </div>
        )}
      </div>
    </Stage>
  );
}
