'use client';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ArrowLeft, ArrowRight, ImagePlus, SlidersHorizontal } from 'lucide-react';
import { LIMITS } from '@memoryfilm/contracts';
import type { AssetView, PhotoChoice } from '@memoryfilm/contracts';
import { ActionBar, Title } from '@/components/page';
import { InAppHint } from '@/components/in-app-hint';
import { Notice } from '@/components/notice';
import { api, messageOf } from '@/lib/api';
import { ACCEPT, checkFiles } from '@/lib/check-files';
import { forgetUpload, retryUpload, startUploads, useUploads } from '@/lib/uploads';
import type { Upload } from '@/lib/uploads';
import { PhotoDialog } from './photo-dialog';
import type { Project } from './use-project';

const WARNINGS: Record<string, string> = {
  low_resolution: 'Low resolution. It may look soft on a TV.',
  panorama: 'Very wide or tall. It will look small unless you fill the screen.',
};

type TileProps = {
  choice: PhotoChoice; index: number; count: number; asset?: AssetView; upload?: Upload; cover: boolean; ending: boolean;
  onMove: (to: number) => void; onOpen: () => void; onRemove: () => void; onRetry: () => void;
};

function Tile({ choice, index, count, asset, upload, cover, ending, onMove, onOpen, onRemove, onRetry }: TileProps) {
  const [over, setOver] = useState(false);
  const name = asset?.filename || upload?.file.name || `photo ${index + 1}`;
  const src = asset?.thumbUrl ?? (upload && !/hei[cf]$/i.test(upload.file.name) ? upload.preview : null);
  const ready = asset?.state === 'ready';
  const lost = asset?.state === 'awaiting_upload' && !upload;
  const failed = asset?.state === 'rejected' || upload?.state === 'failed' || lost;
  const arrow = 'flex size-11 items-center justify-center rounded-full transition-colors hover:bg-sung hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink';
  return (
    <li draggable={ready} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(index))}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const from = e.dataTransfer.getData('text/plain'); if (/^\d+$/.test(from)) window.dispatchEvent(new CustomEvent('mf-reorder', { detail: { from: Number(from), to: index } })); }}
      data-testid="photo-tile">
      <div className={`relative overflow-hidden rounded-field ${over ? 'ring-6 ring-sung' : ''}`}>
        <button type="button" className="group relative block aspect-[4/3] w-full bg-tint" onClick={onOpen} disabled={!ready} aria-label={`Adjust photo ${index + 1}, ${name}`}>
          {src ? <img src={src} alt="" draggable={false} className={`absolute inset-0 size-full object-contain ${ready ? '' : 'opacity-60'}`} /> : <span className="flex size-full items-center justify-center p-2 text-[16px] break-all text-soft">{name}</span>}
          {ready && <span aria-hidden className="absolute right-2 bottom-2 rounded-md bg-white p-1.5 text-ink transition-colors group-hover:bg-sung group-hover:text-white"><SlidersHorizontal size={17} /></span>}
        </button>
        {(cover || ending) && <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-sung px-2 py-0.5 text-[16px] font-bold text-white">{cover ? 'Cover' : 'Last picture'}</span>}
      </div>
      {!failed && !ready && (
        <div className="pt-2 text-[16px]">
          {upload && upload.state !== 'done' ? (
            <><progress className="block h-2 w-full" value={upload.progress} max={1} aria-label={`Uploading ${name}`} />{upload.state === 'waiting' ? 'Waiting…' : `${Math.round(upload.progress * 100)}%`}</>
          ) : 'Preparing…'}
        </div>
      )}
      {failed && (
        <div className="pt-2 text-[16px] text-alarm">
          <p>{asset?.problem ?? upload?.problem ?? 'This photo did not finish uploading. Remove it and choose it again.'}</p>
          {upload?.state === 'failed' && asset?.state !== 'rejected' && <button className="btn-quiet mr-4" onClick={onRetry}>Try again</button>}
        </div>
      )}
      {!ready && <button type="button" className="btn-quiet" onClick={onRemove}>Remove</button>}
      {asset?.duplicateOf && <p className="pt-2 text-[16px] text-alarm">You added this photo twice.</p>}
      {asset?.warnings.map((w) => <p key={w} className="pt-2 text-[16px] text-soft">{WARNINGS[w]}</p>)}
      <div className="flex items-center justify-between">
        <button type="button" className={arrow} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={`Move photo ${index + 1} earlier`}><ArrowLeft size={21} strokeWidth={2.5} /></button>
        <span aria-hidden className="font-title text-lg font-black tabular-nums">{index + 1}</span>
        <button type="button" className={arrow} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={`Move photo ${index + 1} later`}><ArrowRight size={21} strokeWidth={2.5} /></button>
      </div>
      <span className="sr-only">{choice.favorite ? 'Favorite' : ''}</span>
    </li>
  );
}

export function Photos({ project, heading, top, notices, onNext }: { project: Project; heading: RefObject<HTMLHeadingElement | null>; top: ReactNode; notices: ReactNode; onNext: () => void }) {
  const { draft, view, update, act, refresh, id } = project;
  const uploads = useUploads();
  const [notes, setNotes] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [spoken, setSpoken] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const assets = new Map(view.assets.map((a) => [a.id, a]));
  const cover = draft.coverAssetId ?? (draft.photos.find((p) => p.assetId !== draft.endingAssetId) ?? draft.photos[0])?.assetId;
  const ending = draft.endingAssetId ?? draft.photos.filter((p) => p.assetId !== cover).at(-1)?.assetId;
  const locked = view.orderId !== null;

  const move = (from: number, to: number) => {
    update((d) => {
      const photos = [...d.photos];
      const [item] = photos.splice(from, 1);
      if (item) photos.splice(to, 0, item);
      return { ...d, photos };
    });
    setSpoken(`Photo ${from + 1} is now number ${to + 1}.`);
  };
  const moveRef = useRef(move);
  useEffect(() => { moveRef.current = move; });
  useEffect(() => {
    const onReorder = (e: Event) => {
      const { from, to } = (e as CustomEvent<{ from: number; to: number }>).detail;
      if (from !== to) moveRef.current(from, to);
    };
    window.addEventListener('mf-reorder', onReorder);
    return () => window.removeEventListener('mf-reorder', onReorder);
  }, []);

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    const { good, problems } = checkFiles([...list], LIMITS.maxPhotos - draft.photos.length);
    setNotes(problems);
    if (!good.length) return;
    try {
      const { tickets } = await act((v) => api<{ version: number; draft: typeof draft; tickets: Parameters<typeof startUploads>[2] }>(`/api/projects/${id}/uploads`, {
        body: { version: v, files: good.map((f) => ({ name: f.name, size: f.size, type: f.type })) },
      }), ['photos']);
      startUploads(id, good, tickets);
      await refresh();
    } catch (e) {
      setNotes([...problems, messageOf(e)]);
    }
  };
  const remove = async (assetId: string) => {
    try {
      await act((v) => api<{ version: number; draft: typeof draft }>(`/api/projects/${id}/assets/${assetId}`, { method: 'DELETE', body: { version: v } }), ['photos', 'coverAssetId', 'endingAssetId']);
      forgetUpload(assetId);
      await refresh();
    } catch (e) {
      setNotes([messageOf(e)]);
    }
  };
  const dated = view.assets.filter((a) => a.takenAt).length;
  const byDate = () => update((d) => ({
    ...d, photos: d.photos.map((p, i) => ({ p, i, t: assets.get(p.assetId)?.takenAt ?? '9999' })).sort((a, b) => a.t.localeCompare(b.t) || a.i - b.i).map((x) => x.p),
  }));
  const waiting = draft.photos.filter((p) => assets.get(p.assetId)?.state !== 'ready').length;
  const short = LIMITS.minPhotos - draft.photos.length;

  return (
    <>
      {top}
      <section className="wrap pt-8">
        {notices}
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <Title focus={heading} lead="The film follows this order. Tap a photo to move it, frame it, or make it the cover.">Put your photos in order</Title>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {dated > 1 && <button className="btn-quiet" onClick={byDate}>Sort by date taken</button>}
            {!locked && draft.photos.length < LIMITS.maxPhotos && (
              <button className="btn-plain" onClick={() => picker.current?.click()}><ImagePlus size={20} aria-hidden /> Add photos</button>
            )}
            <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" data-testid="add-files" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
          </div>
        </div>
        <div className="mt-6 space-y-2 empty:hidden"><InAppHint why="Adding photos may not work here." />{notes.map((n) => <Notice key={n} tone="problem">{n}</Notice>)}</div>
        <ol className="mt-7 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
          {draft.photos.map((p, i) => (
            <Tile key={p.assetId} choice={p} index={i} count={draft.photos.length} asset={assets.get(p.assetId)} upload={uploads.get(p.assetId)}
              cover={p.assetId === cover} ending={p.assetId === ending} onMove={(to) => move(i, to)} onOpen={() => setOpen(p.assetId)}
              onRemove={() => void remove(p.assetId)} onRetry={() => void retryUpload(id, p.assetId)} />
          ))}
        </ol>
        <p className="sr-only" aria-live="polite">{spoken}</p>
        {open && (
          <PhotoDialog project={project} assetId={open} cover={open === cover} ending={open === ending} index={draft.photos.findIndex((p) => p.assetId === open)} onMove={(to) => move(draft.photos.findIndex((p) => p.assetId === open), to)} onClose={() => setOpen(null)}
            onRemove={locked ? undefined : () => { setOpen(null); void remove(open); heading.current?.focus(); }}
            onCover={() => update((d) => ({ ...d, coverAssetId: open, endingAssetId: d.endingAssetId === open ? null : d.endingAssetId }))}
            onEnding={() => update((d) => ({ ...d, endingAssetId: open, coverAssetId: cover === open ? null : d.coverAssetId }))} />
        )}
      </section>
      <ActionBar>
        <p className="text-[16px]"><strong className="tabular-nums">{draft.photos.length} of {LIMITS.maxPhotos} photos.</strong> {short > 0 ? `Add ${short} more before you make the film.` : waiting > 0 ? 'They keep uploading while you write.' : ''}</p>
        <button className="btn-main ml-auto max-sm:w-full" onClick={onNext}>Next: your memories</button>
      </ActionBar>
    </>
  );
}
