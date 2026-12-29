import { BEAT_SOURCE } from '@memoryfilm/contracts';
import type { Beat, Paragraph, Sentence } from '@memoryfilm/contracts';
import type { StoryInput, StoryResult, StoryWriter } from './types.ts';

const splitter = new Intl.Segmenter('en', { granularity: 'sentence' });
const NONE = { inputTokens: 0, outputTokens: 0 };

/** The creator's answer, sentence by sentence, with nothing added. Also the fallback when a provider fails. */
export function ownWords(input: StoryInput, beat: Beat): Sentence[] {
  const id = BEAT_SOURCE[beat];
  const MAX = 60;
  return [...splitter.segment(input.answers[id].replace(/\s+/g, ' ').trim())]
    .map((s) => s.segment.trim())
    .filter(Boolean)
    .reduce<string[]>((out, s) => {
      // Very choppy answers share a line rather than losing their last sentences.
      if (out.length < MAX) out.push(s);
      else out[MAX - 1] += ` ${s}`;
      return out;
    }, [])
    .map((text, i, all) => ({ text: i === all.length - 1 && !/[.!?…"”]$/.test(text) ? `${text}.` : text, sourceIds: [id] }));
}

const CASUAL: [RegExp, string][] = [
  [/\bI am\b/g, 'I’m'], [/\bI have\b(?= \w+(ed|en)\b)/g, 'I’ve'], [/\byou are\b/gi, 'you’re'], [/\bdid not\b/g, 'didn’t'], [/\bdo not\b/g, 'don’t'],
  [/\bcould not\b/g, 'couldn’t'], [/\bwas not\b/g, 'wasn’t'], [/\bit is\b/g, 'it’s'], [/\bthat is\b/g, 'that’s'], [/\bcannot\b/g, 'can’t'],
];

export function localWriter(): StoryWriter {
  return {
    demo: true,
    costMicros: () => 0,
    async write(input, beats): Promise<StoryResult> {
      return { paragraphs: beats.map((beat) => ({ beat, sentences: ownWords(input, beat) })), followUp: null, usage: NONE };
    },
    async revise(_input, paragraph: Paragraph, how): Promise<StoryResult> {
      const now = [...splitter.segment(paragraph.text)].map((s) => s.segment.trim()).filter(Boolean);
      const kept = how === 'shorter' && now.length > 1 ? now.slice(0, -1) : now;
      const text = (s: string) => (how === 'casual' ? CASUAL.reduce((t, [from, to]) => t.replace(from, to), s) : s);
      return { paragraphs: [{ beat: paragraph.beat, sentences: kept.map((s) => ({ text: text(s), sourceIds: [BEAT_SOURCE[paragraph.beat]] })) }], followUp: null, usage: NONE };
    },
  };
}
