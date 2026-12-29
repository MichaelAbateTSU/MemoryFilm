'use client';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Beat, PhotoChoice } from '@memoryfilm/contracts';
import type { Project } from './use-project';

const ZOOM = 1.045;

function Frame({ choice, url, scale, label }: { choice: PhotoChoice; url: string; scale: number; label: string }) {
  const at = `${choice.focal.x * 100}% ${choice.focal.y * 100}%`;
  return (
    <figure className="min-w-0">
      <div className="relative aspect-video overflow-hidden rounded-field bg-night">
        {choice.fit === 'whole' && <img src={url} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-50 blur-xl" />}
        <img src={url} alt="" className="absolute inset-0 size-full"
          style={choice.fit === 'fill' ? { objectFit: 'cover', objectPosition: at, transformOrigin: at, transform: `scale(${scale})` } : { objectFit: 'contain', padding: '2%', transform: `scale(${scale})` }} />
      </div>
      <figcaption className="mt-1 text-[16px] text-soft">{label}</figcaption>
    </figure>
  );
}

export function PhotoDialog({ project, assetId, cover, ending, index, onMove, onClose, onCover, onEnding, onRemove }: {
  project: Project; assetId: string; cover: boolean; ending: boolean; index: number; onMove: (to: number) => void; onClose: () => void; onCover: () => void; onEnding: () => void; onRemove?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { draft, view, update } = project;
  const choice = draft.photos.find((p) => p.assetId === assetId);
  const asset = view.assets.find((a) => a.id === assetId);
  useEffect(() => { dialog.current?.showModal(); }, []);
  if (!choice || !asset?.thumbUrl) return null;

  const set = (change: Partial<PhotoChoice>) => update((d) => ({ ...d, photos: d.photos.map((p) => (p.assetId === assetId ? { ...p, ...change } : p)) }));
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const tap = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    set({ focal: { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) } });
  };
  const nudge = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
    if (!step) return;
    e.preventDefault();
    set({ focal: { x: clamp(choice.focal.x + step[0]!), y: clamp(choice.focal.y + step[1]!) } });
  };
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="photo-title" className="m-auto max-h-[94dvh] w-[min(94vw,56rem)] overflow-y-auto rounded-panel bg-white text-ink">
      <div className="p-5 pb-6 sm:p-7">
        <h2 id="photo-title" className="mb-5 title-2">How this photo is shown</h2>
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
          <div className="space-y-5">
            <fieldset className="grid gap-2.5 sm:grid-cols-2">
              <legend className="sr-only">Framing</legend>
              {([['whole', 'Show the whole photo'], ['fill', 'Fill the screen']] as const).map(([v, label]) => (
                <label key={v} className="choice leading-snug"><input type="radio" name="fit" checked={choice.fit === v} onChange={() => set({ fit: v })} />{label}</label>
              ))}
            </fieldset>
            {choice.fit === 'fill' && (
              <div>
                <p className="mb-2 text-[16px]">Tap the most important part, usually a face. You can also use the arrow keys.</p>
                <button type="button" className="relative mx-auto block" onClick={tap} onKeyDown={nudge} aria-label={`Focal point, ${Math.round(choice.focal.x * 100)}% across and ${Math.round(choice.focal.y * 100)}% down`}>
                  <img src={asset.thumbUrl} alt="" className="max-h-56 rounded-field" />
                  <span aria-hidden className="absolute size-8 -translate-1/2 rounded-full border-4 border-white ring-3 ring-sung" style={{ left: `${choice.focal.x * 100}%`, top: `${choice.focal.y * 100}%` }} />
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Frame choice={choice} url={asset.thumbUrl} scale={1} label={choice.still ? 'It stays like this' : 'One end of the slow zoom'} />
              {!choice.still && <Frame choice={choice} url={asset.thumbUrl} scale={ZOOM} label="The other end" />}
            </div>
          </div>
          <div className="space-y-2.5">
            <label className="block pb-3">
              <span className="label">Place in the film</span>
              <select className="field tabular-nums" value={index} onChange={(e) => onMove(Number(e.target.value))}>
                {draft.photos.map((p, i) => <option key={p.assetId} value={i}>{i + 1} of {draft.photos.length}</option>)}
              </select>
            </label>
            <label className="choice"><input type="checkbox" checked={cover} disabled={cover} onChange={onCover} />Use as the cover</label>
            <label className="choice"><input type="checkbox" checked={ending} disabled={ending} onChange={onEnding} />End the film on this photo</label>
            <label className="choice"><input type="checkbox" checked={choice.favorite} onChange={(e) => set({ favorite: e.target.checked })} />A favorite. Show it a little longer.</label>
            <label className="choice"><input type="checkbox" checked={choice.still} onChange={(e) => set({ still: e.target.checked })} />Keep it still</label>
            <label className="block pt-3">
              <span className="label">Goes with</span>
              <select className="field" value={choice.beat ?? ''} onChange={(e) => set({ beat: (e.target.value || null) as Beat | null })}>
                <option value="">Wherever it falls in the order</option>
                <option value="opening">The little thing they always do</option>
                <option value="moment">The day you still talk about</option>
                <option value="reflection">What you do because of them</option>
              </select>
            </label>
          </div>
        </div>
      </div>
      <div className="sticky bottom-0 flex items-center justify-between gap-4 border-t-3 border-ink bg-white px-5 py-3 sm:px-7">
        {onRemove ? <button className="btn-quiet text-alarm" onClick={onRemove}>Remove from the film</button> : <span />}
        <button className="btn-main" onClick={() => dialog.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
