import { randomUUID } from 'node:crypto';
import { DraftSchema } from '@memoryfilm/contracts';
import type { Beat, Draft } from '@memoryfilm/contracts';
import type { CompileInput } from '@memoryfilm/film';

export const TEXT: Record<Beat, string> = {
  opening: 'Mom, you always put an extra plate on the table. Just in case somebody came by.',
  moment: 'I still remember the night my car broke down after work. You came to get me in your pajamas, with a thermos of coffee.',
  reflection: 'I catch myself doing it now. I put out one more plate.',
};

export function filmDraft(photos: number | string[] = 12, change: Partial<Record<keyof Draft, unknown>> = {}): Draft {
  const ids = typeof photos === 'number' ? Array.from({ length: photos }, () => randomUUID()) : photos;
  return DraftSchema.parse({
    recipientName: 'Mom', creatorName: 'Dani', dedication: 'Happy birthday, Mom. Love, Dani.',
    answers: { habit: 'You always put an extra plate on the table in case someone came by.', moment: 'My car broke down after work. You came in your pajamas with a thermos of coffee.', change: 'I put out one more plate now.' },
    photos: ids.map((assetId) => ({ assetId })),
    script: (['opening', 'moment', 'reflection'] as const).map((beat) => ({ beat, text: TEXT[beat], approved: true })),
    ...change,
  });
}

export function compileInput(draft: Draft, seconds: Partial<Record<Beat | 'closing', number>> = {}): CompileInput {
  const clip = (s: number) => ({ assetId: randomUUID(), digest: 'd', durationSamples: Math.round(s * 24000), sampleRate: 24000 });
  return {
    draft, speech: { engine: 'test', voice: 'test', demo: false },
    photos: Object.fromEntries(draft.photos.map((p, i) => [p.assetId, { digest: `photo-${i}`, width: i % 3 === 0 ? 1200 : 1600, height: i % 3 === 0 ? 1600 : 1200 }])),
    clips: { opening: clip(seconds.opening ?? 6), moment: clip(seconds.moment ?? 14), reflection: clip(seconds.reflection ?? 9), closing: clip(seconds.closing ?? 3) },
  };
}
