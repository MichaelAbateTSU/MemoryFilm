'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
import type { PlayerRef } from '@remotion/player';
import type { PreviewView } from '@memoryfilm/contracts';
import { MemoryFilm } from '@memoryfilm/film/composition';
import { report } from '@/lib/api';

const LABELS: Record<string, string> = { cover: 'Title', opening: 'Opening', moment: 'The day', reflection: 'What stayed', closing: 'Last line' };

/** Plays the same composition, timing and audio that the paid export is rendered from. */
export function Theater({ film, projectId }: { film: PreviewView; projectId: string }) {
  const player = useRef<PlayerRef>(null);
  const [captions, setCaptions] = useState(true);
  const [scene, setScene] = useState('cover');
  const { manifest } = film;
  const props = useMemo(
    () => ({ manifest: captions ? manifest : { ...manifest, captionStyle: 'off' as const }, urls: film.urls, watermark: true }),
    [manifest, film.urls, captions],
  );
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    let told = false;
    const onFrame = ({ detail: { frame } }: { detail: { frame: number } }) => {
      setScene(manifest.scenes.findLast((s) => s.from <= frame)?.id ?? 'cover');
      if (!told && p.isPlaying() && frame > manifest.durationInFrames * 0.75) {
        told = true;
        report('preview_75', projectId);
      }
    };
    p.addEventListener('frameupdate', onFrame);
    return () => p.removeEventListener('frameupdate', onFrame);
  }, [manifest, projectId]);
  const jump = (frame: number) => {
    player.current?.seekTo(frame);
    player.current?.play();
  };
  return (
    <div data-testid="theater">
      <Player ref={player} component={MemoryFilm} inputProps={props} durationInFrames={manifest.durationInFrames} fps={manifest.fps}
        compositionWidth={manifest.width} compositionHeight={manifest.height} controls clickToPlay doubleClickToFullscreen showVolumeControls initiallyMuted={false}
        numberOfSharedAudioTags={manifest.narration.length + 2} acknowledgeRemotionLicense className="overflow-hidden sm:rounded-panel" style={{ width: '100%', aspectRatio: '16 / 9' }} />
      <div className="mt-2 flex flex-wrap items-center gap-x-5 px-5 sm:px-0">
        <span className="sr-only">Jump to</span>
        {manifest.scenes.map((s) => (
          <button key={s.id} onClick={() => jump(s.from)} aria-current={scene === s.id || undefined} className={`btn-quiet ${scene === s.id ? 'text-stage decoration-stage' : 'no-underline hover:underline'}`}>{LABELS[s.id] ?? s.id}</button>
        ))}
        {manifest.captionStyle === 'subtitle' && (
          <label className="ml-auto flex min-h-11 items-center gap-2.5"><input type="checkbox" className="tick accent-stage" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />Captions</label>
        )}
      </div>
      {!captions && manifest.captionStyle === 'subtitle' && <p className="px-5 text-[16px]  sm:px-0">Captions are hidden here only. To leave them out of the finished film, turn them off under Words.</p>}
    </div>
  );
}
