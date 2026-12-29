import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { z } from 'zod';
import { ANSWER_KEYS, BeatSchema, SourceIdSchema } from '@memoryfilm/contracts';
import type { Beat } from '@memoryfilm/contracts';
import { REVISE, SYSTEM } from './prompts.ts';
import type { StoryInput, StoryResult, StoryWriter, Usage } from './types.ts';
import { storyProblems } from './validate.ts';

const Output = z.object({
  paragraphs: z.array(z.object({ beat: BeatSchema, sentences: z.array(z.object({ text: z.string(), sourceIds: z.array(SourceIdSchema) })) })),
  followUp: z.object({ answer: z.enum(ANSWER_KEYS), question: z.string() }).nullable(),
});

export class StoryUnavailable extends Error {
  constructor(readonly code: string, readonly usage: Usage = { inputTokens: 0, outputTokens: 0 }) {
    super(code);
    this.name = 'StoryUnavailable';
  }
}

export type OpenAiOptions = {
  apiKey: string;
  model: string;
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  baseURL?: string;
};

export function openAiWriter(options: OpenAiOptions): StoryWriter {
  const client = new OpenAI({ apiKey: options.apiKey, baseURL: options.baseURL, timeout: 45_000, maxRetries: 1 });

  async function ask(input: StoryInput, beats: Beat[], request: Record<string, unknown>): Promise<StoryResult> {
    const usage: Usage = { inputTokens: 0, outputTokens: 0 };
    const messages: { role: 'user' | 'assistant'; content: string }[] = [{ role: 'user', content: JSON.stringify({ ...request, beats, source: input }) }];
    // One generation and, if a check fails, one repair.
    for (let attempt = 0; attempt < 2; attempt++) {
      let output: z.infer<typeof Output> | null = null;
      try {
        const res = await client.responses.parse({
          model: options.model, store: false, instructions: SYSTEM, input: messages, max_output_tokens: 4000, reasoning: { effort: 'low' },
          text: { format: zodTextFormat(Output, 'film_story') },
        });
        usage.inputTokens += res.usage?.input_tokens ?? 0;
        usage.outputTokens += res.usage?.output_tokens ?? 0;
        output = res.output_parsed;
      } catch (e) {
        if (e instanceof OpenAI.APIError) throw new StoryUnavailable(`story_http_${e.status ?? 'unreachable'}`, usage);
        if (!(e instanceof SyntaxError) && !(e instanceof z.ZodError) && !(e instanceof OpenAI.OpenAIError)) throw e;
      }
      if (output?.followUp && output.paragraphs.length === 0)
        return { paragraphs: [], followUp: { ...output.followUp, question: output.followUp.question.slice(0, 240) }, usage };
      const problems = output ? storyProblems(input, output.paragraphs, beats) : ['The reply was not valid JSON for the schema.'];
      if (output && problems.length === 0) return { paragraphs: output.paragraphs, followUp: null, usage };
      if (output) messages.push({ role: 'assistant', content: JSON.stringify(output) });
      messages.push({ role: 'user', content: `Fix these problems and return the full result again:\n${problems.slice(0, 12).join('\n')}` });
    }
    throw new StoryUnavailable('story_failed_checks', usage);
  }

  return {
    demo: false,
    costMicros: (u) => Math.ceil(u.inputTokens * options.inputUsdPerMTok + u.outputTokens * options.outputUsdPerMTok),
    write: (input, beats) => ask(input, beats, { task: 'Write the paragraphs.' }),
    revise: (input, paragraph, how) => ask(input, [paragraph.beat], { task: REVISE[how], currentParagraph: paragraph.text }),
  };
}
