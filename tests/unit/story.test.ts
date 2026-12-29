import { describe, expect, it } from 'vitest';
import { spokenText } from '@memoryfilm/contracts';
import type { Beat } from '@memoryfilm/contracts';
import { localWriter, numbers, ownWords, storyProblems } from '@memoryfilm/story';
import type { StoryInput, Written } from '@memoryfilm/story';
import examples from '../fixtures/stories.json' with { type: 'json' };

const input: StoryInput = {
  recipientName: 'Mom', creatorName: 'Dani', pov: 'I',
  answers: { habit: 'She put an extra plate out.', moment: 'We sat in the driveway for twenty minutes with coffee.', change: 'I set an extra plate too.' },
};
const one = (text: string, sourceIds: Written['sentences'][number]['sourceIds'] = ['moment']): Written[] => [{ beat: 'moment', sentences: [{ text, sourceIds }] }];
const check = (text: string, ids?: Parameters<typeof one>[1], i = input) => storyProblems(i, one(text, ids), ['moment']);

describe('story checks', () => {
  it('accepts a faithful paragraph, including digits for a number written as a word', () => {
    expect(check('We sat in the driveway for twenty minutes, just talking.')).toEqual([]);
    expect(check('We sat there for 20 minutes with coffee.')).toEqual([]);
  });
  it.each([
    ['sixty-five', '65'], ['twenty five', '25'], ['nineteen ninety-four', '1994'], ['twenty twenty', '2020'], ['two hundred and six', '206'], ['a hundred', '100'], ['three thousand', '3000'], ['1,200', '1200'], ['thirteen', '13'],
  ])('reads %s as %s', (words, value) => expect([...numbers(words)]).toEqual([value]));
  it('does not treat a lone "one" as a fact', () => expect([...numbers('one more plate')]).toEqual([]));
  it.each([
    ['a new number', 'We sat in the driveway for forty minutes.', /number 40/],
    ['a new name', 'We sat in the driveway with Marcus.', /name "Marcus"/],
    ['an invented quote', 'You said, “I am so proud of you,” in the driveway.', /quotation/],
  ])('rejects %s', (_label, text, expected) => expect(check(text).join()).toMatch(expected));
  it('rejects sentences with no source, or a source the creator left blank', () => {
    expect(check('We sat in the driveway.', []).join()).toMatch(/source/);
    expect(check('We sat in the driveway.', ['moment', 'change'], { ...input, answers: { ...input.answers, change: ' ' } }).join()).toMatch(/source/);
  });
  it('requires the requested beats and the right answer for each', () => {
    expect(storyProblems(input, one('We sat.'), ['opening', 'moment']).join()).toMatch(/exactly these beats/);
    expect(check('Mom, hello.', ['recipient']).join()).toMatch(/must use the "moment" answer/);
  });
});

describe('own words', () => {
  it.each(examples.map((e) => [e.label, e] as const))('uses only what was written: %s', async (_label, e) => {
    const example = e as unknown as StoryInput & { label: string };
    const beats = (['opening', 'moment', 'reflection'] as Beat[]).filter((b) => ownWords(example, b).length);
    const { paragraphs } = await localWriter().write(example, beats);
    expect(storyProblems(example, paragraphs, beats)).toEqual([]);
    const said = paragraphs.flatMap((p) => p.sentences.map((s) => s.text)).join(' ').replace(/[\s.]/g, '');
    expect(said).toBe(Object.values(example.answers).join('').replace(/[\s.]/g, ''));
  });
});

describe('pronunciation', () => {
  it('changes only whole matches of the name, and treats it as plain text', () => {
    const d = { recipientName: 'Siobhán', spokenName: 'shiv-awn' };
    expect(spokenText('Siobhán, thank you. Siobhánette is not you.', d)).toBe('shiv-awn, thank you. Siobhánette is not you.');
    expect(spokenText('Hi A.J. (AXJ)', { recipientName: 'A.J.', spokenName: 'Ay $& Jay' })).toBe('Hi Ay $& Jay (AXJ)');
  });
});
