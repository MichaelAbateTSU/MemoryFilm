import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openAiWriter } from '@memoryfilm/story';
import type { StoryInput } from '@memoryfilm/story';

type Sent = { store: boolean; instructions: string; input: { role: string; content: string }[] };
const sent: Sent[] = [];
let replies: (object | number)[] = [];
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    sent.push(JSON.parse(raw) as Sent);
    const reply = replies.shift() ?? 500;
    if (typeof reply === 'number') return void res.writeHead(reply, { 'content-type': 'application/json' }).end('{"error":{"message":"no"}}');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      id: 'r', object: 'response', status: 'completed', usage: { input_tokens: 100, output_tokens: 50 },
      output: [{ type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(reply), annotations: [] }] }],
    }));
  });
});
let writer: ReturnType<typeof openAiWriter>;
beforeAll(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  writer = openAiWriter({ apiKey: 'test', model: 'test', inputUsdPerMTok: 1, outputUsdPerMTok: 2, baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
});
afterAll(() => void server.close());
beforeEach(() => { sent.length = 0; });

const input: StoryInput = { recipientName: 'Mom', creatorName: 'Dani', pov: 'I', answers: { habit: 'You whistle.', moment: '', change: '' } };
const story = (text: string) => ({ paragraphs: [{ beat: 'opening', sentences: [{ text, sourceIds: ['habit'] }] }], followUp: null });

describe('OpenAI writer', () => {
  it('asks not to be stored and returns checked paragraphs with their cost', async () => {
    replies = [story('You whistle.')];
    const r = await writer.write(input, ['opening']);
    expect(r.paragraphs[0]!.sentences[0]!.text).toBe('You whistle.');
    expect(sent[0]!.store).toBe(false);
    expect(writer.costMicros(r.usage)).toBe(200);
  });
  it('repairs an invented fact once, then gives up rather than return it', async () => {
    replies = [story('You whistle at 6 every day.'), story('You whistle.')];
    const fixed = await writer.write(input, ['opening']);
    expect(fixed.usage.inputTokens).toBe(200);
    expect(sent[1]!.input.at(-1)!.content).toContain('number 6');
    replies = [story('You whistle with Marcus.'), story('You whistle with Marcus.')];
    await expect(writer.write(input, ['opening'])).rejects.toMatchObject({ code: 'story_failed_checks', usage: { inputTokens: 200 } });
  });
  it('passes along one follow-up question', async () => {
    replies = [{ paragraphs: [], followUp: { answer: 'moment', question: 'Where were you?' } }];
    expect((await writer.write(input, ['opening'])).followUp).toEqual({ answer: 'moment', question: 'Where were you?' });
  });
  it('reports an outage with a safe code', async () => {
    replies = [500, 500];
    await expect(writer.write(input, ['opening'])).rejects.toMatchObject({ code: 'story_http_500' });
  });
});
