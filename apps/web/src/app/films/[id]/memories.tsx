'use client';
import { useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Check } from 'lucide-react';
import { LIMITS } from '@memoryfilm/contracts';
import type { AnswerKey, Beat } from '@memoryfilm/contracts';
import { ActionBar, Title } from '@/components/page';
import type { Project } from './use-project';

type Question = { key: AnswerKey | 'dedication'; beat: Beat | null; ask: string; example: string; hint: string; skippable: boolean };
export const QUESTIONS: Question[] = [
  { key: 'habit', beat: 'opening', ask: 'What’s a little thing they always do?', example: '“You save the corner piece of cake for me.”', hint: 'Small and odd is better than big and kind.', skippable: true },
  { key: 'moment', beat: 'moment', ask: 'Tell me about one day you still talk about.', example: '“My car broke down after a late shift. You came in your pajamas with a thermos of coffee.”', hint: 'Where were you, and what happened?', skippable: true },
  { key: 'change', beat: 'reflection', ask: 'What do you do differently because of them?', example: '“I set an extra plate at my own table now.”', hint: 'Something you caught from them without meaning to.', skippable: true },
  { key: 'dedication', beat: null, ask: 'What should the last line say, word for word?', example: '“Happy birthday, Mom. Love, Dani.”', hint: 'This appears on the last photo exactly as you write it. Nothing rewrites it.', skippable: false },
];

export function Memories({ project, heading, top, notices, onNext }: { project: Project; heading: RefObject<HTMLHeadingElement | null>; top: ReactNode; notices: ReactNode; onNext: () => void }) {
  const { draft, view, update } = project;
  const [at, setAt] = useState(0);
  const q = QUESTIONS[at]!;
  const value = q.key === 'dedication' ? draft.dedication : draft.answers[q.key];
  const setValue = (text: string) => update((d) => (q.key === 'dedication' ? { ...d, dedication: text } : { ...d, answers: { ...d.answers, [q.key]: text } }));
  const move = (to: number) => {
    if (to >= QUESTIONS.length) return onNext();
    flushSync(() => setAt(to));
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  };
  const thumbs = new Map(view.assets.map((a) => [a.id, a.thumbUrl]));
  const max = q.key === 'dedication' ? LIMITS.dedicationChars : LIMITS.answerChars;
  return (
    <>
      {top}
      <section className="wrap pt-8">
        {notices}
        <Title focus={heading} lead={q.hint}><span className="sr-only">Question {at + 1} of {QUESTIONS.length}. </span><label htmlFor="answer">{q.ask}</label></Title>
        <div className="mt-7 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
          <div>
            <textarea id="answer" key={q.key} aria-describedby="hint" className="field min-h-44" maxLength={max} value={value} onChange={(e) => setValue(e.target.value)} />
            <p id="hint" className="hint">For example: {q.example}</p>
            <p className="hint">
              {q.key === 'dedication' ? `${value.length} of ${max} characters` : 'Fragments are fine. Write as if you were talking to them, or use the microphone on your phone’s keyboard.'}
            </p>
          </div>
          {q.beat && view.assets.some((a) => a.thumbUrl) && (
            <fieldset>
              <legend className="label">Do any photos go with this? <span className="font-normal text-soft">Optional</span></legend>
              <ul className="grid grid-cols-4 gap-2.5 sm:grid-cols-8 lg:grid-cols-4">
                {draft.photos.map((p, i) => {
                  const url = thumbs.get(p.assetId);
                  const on = p.beat === q.beat;
                  const elsewhere = p.beat !== null && !on;
                  if (!url) return null;
                  return (
                    <li key={p.assetId}>
                      <label className={`relative block aspect-square overflow-hidden rounded-field ${on ? 'ring-5 ring-sung' : ''} focus-within:outline-3 focus-within:outline-offset-6 focus-within:outline-ink`}>
                        <input type="checkbox" className="sr-only" checked={on} aria-label={`Photo ${i + 1}${elsewhere ? ', already used for another answer' : ''}`}
                          onChange={() => update((d) => ({ ...d, photos: d.photos.map((x) => (x.assetId === p.assetId ? { ...x, beat: on ? null : q.beat } : x)) }))} />
                        <img src={url} alt="" className={`size-full object-cover ${elsewhere ? 'opacity-35' : ''}`} />
                        {on && <span aria-hidden className="absolute right-1.5 bottom-1.5 rounded-full bg-sung p-1 text-white"><Check size={16} strokeWidth={3.5} /></span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
        </div>
      </section>
      <ActionBar>
        <p aria-hidden className="font-bold tabular-nums">{at + 1} of {QUESTIONS.length}</p>
        {at > 0 && <button className="btn-quiet" onClick={() => move(at - 1)}>Back</button>}
        <span className="ml-auto flex items-center gap-x-6">
          {q.skippable && !value.trim() && <button className="btn-quiet" onClick={() => move(at + 1)}>Skip this one</button>}
          <button className="btn-main" onClick={() => move(at + 1)} disabled={!q.skippable && !value.trim()}>{at === QUESTIONS.length - 1 ? 'Next: the words' : 'Next question'}</button>
        </span>
      </ActionBar>
    </>
  );
}
