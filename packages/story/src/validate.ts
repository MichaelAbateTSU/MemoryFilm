import { BEAT_SOURCE, LIMITS } from '@memoryfilm/contracts';
import type { Beat } from '@memoryfilm/contracts';
import type { StoryInput, Written } from './types.ts';

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Digits and spelled-out numbers as values, so "sixty-five" matches 65 and "nineteen ninety-four" matches 1994. */
export function numbers(text: string): Set<string> {
  const out = new Set<string>((text.match(/\d[\d,]*/g) ?? []).map((n) => n.replace(/,/g, '')));
  const words = text.toLowerCase().match(/[a-z]+|[^a-z\s-]+/g) ?? [];
  const small = (i: number): [number, number] | null => {
    const tens = TENS.indexOf(words[i] ?? '', 2);
    const unit = UNITS.indexOf(words[i] ?? '');
    if (tens === -1) return unit === -1 ? null : [unit, i + 1];
    const next = UNITS.indexOf(words[i + 1] ?? '');
    return next >= 1 && next <= 9 ? [tens * 10 + next, i + 2] : [tens * 10, i + 1];
  };
  for (let i = 0; i < words.length; ) {
    const start = i;
    const first = small(i) ?? (/^(hundred|thousand)$/.test(words[i]!) ? ([1, i] as [number, number]) : null);
    if (!first) {
      i++;
      continue;
    }
    let [value, at] = first;
    const year = value >= 13 && value <= 20 ? small(at) : null;
    if (year && year[0] >= 10) [value, at] = [value * 100 + year[0], year[1]];
    for (const [word, size] of [['hundred', 100], ['thousand', 1000]] as const) {
      if (words[at] !== word) continue;
      value *= size;
      at++;
      const rest = small(words[at] === 'and' ? at + 1 : at);
      if (rest) [value, at] = [value + rest[0], rest[1]];
    }
    // "One" alone is ordinary English ("one more plate"), not a new fact.
    if (value !== 1 || at - start > 1) out.add(String(value));
    i = Math.max(at, start + 1);
  }
  return out;
}

const ORDINARY = new Set(['i', 'i’m', "i'm", 'i’ve', "i've", 'i’ll', "i'll", 'i’d', "i'd", 'mom', 'dad', 'mum']);
function names(sentence: string): string[] {
  return [...sentence.matchAll(/(?<![.!?]["”’)]?\s)(?<!^)(?<![\p{L}])\p{Lu}[\p{L}'’-]+/gu)].map((m) => m[0].replace(/['’]s$/, ''))
    .filter((w) => !ORDINARY.has(w.toLowerCase()));
}

/**
 * Catches the mistakes a machine can catch: facts, names, numbers and quotes that were not in the
 * answers. It cannot prove a sentence is true, which is why the creator approves every paragraph.
 */
export function storyProblems(input: StoryInput, written: Written[], beats: Beat[]): string[] {
  const out: string[] = [];
  const source = [input.recipientName, input.creatorName, ...Object.values(input.answers)].join('\n');
  const known = source.toLowerCase();
  const knownNumbers = numbers(source);
  const available = new Set<string>(['recipient', 'creator', ...Object.entries(input.answers).filter(([, v]) => v.trim()).map(([k]) => k)]);

  const got = written.map((w) => w.beat);
  if (got.length !== beats.length || beats.some((b, i) => got[i] !== b)) out.push(`Return exactly these beats in order: ${beats.join(', ')}.`);
  for (const w of written) {
    const text = joinSentences(w);
    if (!text) out.push(`${w.beat}: empty paragraph.`);
    if (text.length > LIMITS.paragraphChars || text.split(/\s+/).length > 75) out.push(`${w.beat}: too long. Use at most 45 words.`);
    if (!w.sentences.some((s) => s.sourceIds.includes(BEAT_SOURCE[w.beat]))) out.push(`${w.beat}: must use the "${BEAT_SOURCE[w.beat]}" answer.`);
    for (const s of w.sentences) {
      if (s.sourceIds.length === 0 || s.sourceIds.some((id) => !available.has(id))) out.push(`${w.beat}: "${s.text}" has a missing or unknown source.`);
      for (const n of numbers(s.text)) if (!knownNumbers.has(n)) out.push(`${w.beat}: the number ${n} is not in the answers.`);
      for (const n of names(s.text)) if (!known.includes(n.toLowerCase())) out.push(`${w.beat}: the name "${n}" is not in the answers.`);
      for (const q of s.text.matchAll(/["“]([^"”]+)["”]/g))
        if (!known.includes(q[1]!.toLowerCase().replace(/[.,!?]+$/, ''))) out.push(`${w.beat}: do not invent a quotation.`);
    }
    if (input.pov === 'we' && /\b(I|my|me)\b/.test(text) && !/\b(I|my|me)\b/.test(source)) out.push(`${w.beat}: the speakers say "we", not "I".`);
  }
  return [...new Set(out)];
}

export const joinSentences = (w: Written) => w.sentences.map((s) => s.text.trim()).filter(Boolean).join(' ');
