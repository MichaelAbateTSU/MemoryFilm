'use client';
import { useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { report } from '@/lib/api';

export function DemoFilm() {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const play = () => {
    setStarted(true);
    report('demo_played');
    void video.current?.play();
    video.current?.focus();
  };
  return (
    <div className="relative overflow-hidden bg-black sm:rounded-panel">
      <video ref={video} src="/demo/rosa.mp4" poster="/demo/poster.jpg" preload="none" playsInline controls={started} className="block aspect-video w-full" aria-label="Example film: For Mom. The narration is also shown as captions." />
      {!started && (
        <button onClick={play} className="group absolute inset-0 flex items-end p-4 sm:p-6" aria-label="Play, 1 minute. The example film, with sound">
          <span className="btn bg-white text-ink group-hover:bg-ink group-hover:text-white"><Play size={20} fill="currentColor" aria-hidden /> Play, 1 minute</span>
        </button>
      )}
    </div>
  );
}
