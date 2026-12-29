import type { AnswerKey, Beat, Draft, Paragraph, Sentence } from '@memoryfilm/contracts';

export type StoryInput = {
  recipientName: string;
  creatorName: string;
  pov: 'I' | 'we';
  answers: Record<AnswerKey, string>;
};
export type Usage = { inputTokens: number; outputTokens: number };
export type Written = { beat: Beat; sentences: Sentence[] };
export type StoryResult = { paragraphs: Written[]; followUp: { answer: AnswerKey; question: string } | null; usage: Usage };
export type StoryWriter = {
  demo: boolean;
  write(input: StoryInput, beats: Beat[]): Promise<StoryResult>;
  revise(input: StoryInput, paragraph: Paragraph, how: 'shorter' | 'casual'): Promise<StoryResult>;
  costMicros(usage: Usage): number;
};

/** The only fields that ever reach a writing model. No email, ids, photos or file names. */
export function storyInput(draft: Draft): StoryInput {
  return { recipientName: draft.recipientName, creatorName: draft.creatorName, pov: draft.pov, answers: draft.answers };
}
