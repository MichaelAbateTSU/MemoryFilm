import type { Caption, Manifest, MediaUrls, PhotoShot } from '@memoryfilm/contracts';
import { AbsoluteFill, Easing, Html5Audio, Img, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { FilmFonts } from './fonts.tsx';

export type FilmProps = { manifest: Manifest; urls: MediaUrls; watermark: boolean };

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const SERIF = '"Newsreader Film", "Noto Color Emoji", Georgia, serif';
const PAPER = '#fbf6ec';
const SAFE_X = 150;
const SAFE_Y = 78;

function Shot({ shot, url }: { shot: PhotoShot; url: { image: string; backdrop: string } }) {
  const frame = useCurrentFrame();
  const length = shot.duration + shot.hold;
  const opacity = shot.dissolve ? interpolate(frame, [0, shot.dissolve], [0, 1], clamp) : 1;
  const scale = interpolate(frame, [0, length], [shot.zoom.from, shot.zoom.to], clamp);
  const focal = `${shot.focal.x * 100}% ${shot.focal.y * 100}%`;
  if (shot.fit === 'fill')
    return (
      <AbsoluteFill style={{ opacity, overflow: 'hidden', background: '#1d1713' }}>
        <Img src={url.image} style={{ maxWidth: 'none', width: '100%', height: '100%', objectFit: 'cover', objectPosition: focal, transform: `scale(${scale})`, transformOrigin: focal }} />
      </AbsoluteFill>
    );

  // The whole photo stays visible at both ends of the zoom.
  const box = { w: 1920 * 0.95, h: 1080 * 0.93 };
  const ratio = Math.min(box.w / shot.width, box.h / shot.height);
  const fillsFrame = Math.abs(shot.width / shot.height - 16 / 9) < 0.02;
  const w = fillsFrame ? 1920 : shot.width * ratio;
  const h = fillsFrame ? 1080 : shot.height * ratio;
  return (
    <AbsoluteFill style={{ opacity, overflow: 'hidden', background: '#1d1713' }}>
      <Img src={url.backdrop} style={{ position: 'absolute', inset: '-4%', maxWidth: 'none', width: '108%', height: '108%', objectFit: 'cover' }} />
      <AbsoluteFill style={{ background: 'rgba(24, 17, 12, 0.42)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Img src={url.image} style={{ maxWidth: 'none', width: w, height: h, transform: `scale(${scale})`, boxShadow: fillsFrame ? 'none' : '0 18px 70px rgba(0,0,0,0.42)' }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function Title({ text, duration }: { text: string; duration: number }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [12, 34, duration - 16, duration - 2], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ opacity, justifyContent: 'flex-end', background: 'linear-gradient(to top, rgba(18,12,8,0.72), rgba(18,12,8,0) 46%)' }}>
      <div style={{ padding: `${SAFE_Y}px ${SAFE_X}px`, textAlign: 'center', textWrap: 'balance', color: PAPER, fontFamily: SERIF, fontSize: text.length > 34 ? 72 : 104, lineHeight: 1.08, letterSpacing: '-0.015em', overflowWrap: 'anywhere' }}>
        {text}
      </div>
    </AbsoluteFill>
  );
}

function Subtitle({ caption, card }: { caption: Caption; card: boolean }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 5], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', background: card ? 'linear-gradient(to top, rgba(18,12,8,0.78), rgba(18,12,8,0) 52%)' : 'linear-gradient(to top, rgba(18,12,8,0.86), rgba(18,12,8,0.74) 20%, rgba(18,12,8,0) 42%)' }}>
      <div style={{ opacity, marginBottom: card ? 110 : SAFE_Y, maxWidth: card ? 1400 : 1240, textAlign: 'center', textWrap: 'balance', color: PAPER, fontFamily: SERIF, fontSize: card ? 66 : 50, lineHeight: 1.26, textShadow: '0 2px 14px rgba(0,0,0,0.65)', overflowWrap: 'anywhere' }}>
        {caption.text}
      </div>
    </AbsoluteFill>
  );
}

function Dedication({ text, duration }: { text: string; duration: number }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [6, 30], [0, 1], clamp);
  const size = text.length > 110 ? 62 : text.length > 60 ? 78 : 96;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-end', paddingBottom: SAFE_Y + 34 }}>
      <AbsoluteFill style={{ opacity, background: 'linear-gradient(to top, rgba(18,12,8,0.9), rgba(18,12,8,0.62) 28%, rgba(18,12,8,0) 62%)' }} />
      <div style={{ position: 'relative', opacity, transform: `translateY(${interpolate(frame, [6, 40], [14, 0], { ...clamp, easing: Easing.out(Easing.cubic) })}px)`, maxWidth: 1920 - SAFE_X * 2, whiteSpace: 'pre-wrap', textAlign: 'center', textWrap: 'balance', color: PAPER, fontFamily: SERIF, fontSize: size, lineHeight: 1.18, letterSpacing: '-0.01em', overflowWrap: 'anywhere', textShadow: '0 2px 24px rgba(0,0,0,0.5)' }}>
        {text}
      </div>
      <AbsoluteFill style={{ background: '#000', opacity: interpolate(frame, [duration - 26, duration - 2], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
}

export function MemoryFilm({ manifest: m, urls, watermark }: FilmProps) {
  const points = m.music?.envelope;
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <FilmFonts base={urls.staticBase} />
      {m.scenes.flatMap((s) => s.photos).map((shot) => (
        <Sequence key={shot.id} name={shot.id} from={shot.from} durationInFrames={shot.duration + shot.hold} premountFor={m.fps}>
          <Shot shot={shot} url={urls.photos[shot.assetId]!} />
        </Sequence>
      ))}
      <Sequence name="title" durationInFrames={m.scenes[0]!.duration}>
        <Title text={m.title} duration={m.scenes[0]!.duration} />
      </Sequence>
      {m.captionStyle !== 'off' &&
        m.captions.map((c) => (
          <Sequence key={c.from} name="caption" from={c.from} durationInFrames={c.duration}>
            <Subtitle caption={c} card={m.captionStyle === 'card'} />
          </Sequence>
        ))}
      <Sequence name="dedication" from={m.dedication.from} durationInFrames={m.dedication.duration}>
        <Dedication text={m.dedication.text} duration={m.dedication.duration} />
      </Sequence>
      {m.music && points && (
        <Html5Audio
          src={`${urls.staticBase}/music/${m.music.track}.mp3`}
          volume={(f) => interpolate(f, points.map((p) => p.frame), points.map((p) => p.volume), clamp)}
        />
      )}
      {m.narration.map((n) => (
        <Sequence key={n.id} name={`voice-${n.id}`} from={n.from} durationInFrames={n.duration} premountFor={m.fps}>
          <Html5Audio src={urls.narration[n.assetId]!} />
        </Sequence>
      ))}
      {watermark && (
        <div style={{ position: 'absolute', top: 44, right: 56, color: PAPER, opacity: 0.62, fontFamily: SERIF, fontSize: 34, textShadow: '0 1px 8px rgba(0,0,0,0.7)' }}>
          MemoryFilm preview
        </div>
      )}
    </AbsoluteFill>
  );
}
