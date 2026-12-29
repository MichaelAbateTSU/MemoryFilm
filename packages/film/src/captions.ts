import type { Caption } from '@memoryfilm/contracts';

export const CAPTION_CHARS = 84;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function splitLong(sentence: string, max: number): string[] {
  const chars = [...graphemes.segment(sentence)].map((s) => s.segment);
  if (chars.length <= max) return [sentence];
  const parts = Math.ceil(chars.length / max);
  const target = Math.round(chars.length / parts);
  let best = -1;
  let bestScore = Infinity;
  for (let i = 1; i < Math.min(chars.length, max + 1); i++) {
    if (chars[i] !== ' ') continue;
    const afterPause = /[,;:\u2014\u2013-]/.test(chars[i - 1] ?? '');
    const score = Math.abs(i - target) - (afterPause ? 14 : 0);
    if (score < bestScore) {
      best = i;
      bestScore = score;
    }
  }
  const cut = best === -1 ? max : best;
  const head = chars.slice(0, cut).join('').trim();
  const tail = chars.slice(cut).join('').trim();
  return [head, ...(tail ? splitLong(tail, max) : [])];
}

/** Short phrases that fit on two lines, breaking at sentences first and commas second. */
export function captionPhrases(text: string, max = CAPTION_CHARS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  return [...sentences.segment(clean)].map((s) => s.segment.trim()).filter(Boolean).flatMap((s) => splitLong(s, max));
}

/**
 * Times phrases across measured speech. Boundaries start proportional to text length and
 * snap to the nearest real pause in the recording when one is close enough.
 */
export function timeCaptions(opts: {
  phrases: string[];
  from: number;
  duration: number;
  fps: number;
  pauses?: { at: number; length: number }[];
}): Caption[] {
  const { phrases, from, duration, fps, pauses = [] } = opts;
  if (phrases.length === 0) return [];
  const weights = phrases.map((p) => p.length + 6);
  const total = weights.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let sum = 0;
  for (let i = 0; i < phrases.length - 1; i++) {
    sum += weights[i]!;
    const guess = (sum / total) * duration;
    const near = pauses
      .map((p) => ({ frame: (p.at + p.length / 2) * fps, length: p.length }))
      .filter((p) => Math.abs(p.frame - guess) < fps * 1.2)
      .sort((a, b) => Math.abs(a.frame - guess) - a.length * fps - (Math.abs(b.frame - guess) - b.length * fps))[0];
    const min = bounds[i]! + 1;
    const max = duration - (phrases.length - 1 - i);
    bounds.push(Math.min(max, Math.max(min, Math.round(near?.frame ?? guess))));
  }
  bounds.push(duration);
  return phrases.map((text, i) => ({ from: from + bounds[i]!, duration: bounds[i + 1]! - bounds[i]!, text }));
}
