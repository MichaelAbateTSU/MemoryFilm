import { Fragment } from 'react';

/** Milliseconds each word starts and lasts. */
export type Beat = [at: number, length: number];

/** A guess at speaking speed, for words nobody has recorded yet. */
export function beatsFor(text: string, from = 0): Beat[] {
  let at = from;
  return text.split(/\s+/).filter(Boolean).map((w) => {
    const length = 110 + Math.min(w.length, 14) * 45;
    const beat: Beat = [at, length];
    at += length + (/[,.;:!?…]$/.test(w) ? 280 : 45);
    return beat;
  });
}

/** Words that can fill with color as they are said. Decorative on its own, so give screen readers the plain sentence. */
export function Words({ text, beats }: { text: string; beats?: Beat[] }) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.map((w, i) => (
    <Fragment key={`${i}-${w}`}>
      <span className="word" data-word={w} style={beats?.[i] && ({ '--at': `${beats[i][0]}ms`, '--for': `${beats[i][1]}ms` } as React.CSSProperties)}>{w}</span>{' '}
    </Fragment>
  ));
}

export const Count = () => <span className="count" aria-hidden><i /><i /><i /></span>;
