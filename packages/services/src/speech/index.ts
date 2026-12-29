import { createRequire } from 'node:module';
import path from 'node:path';
import type { Voice } from '@memoryfilm/contracts';
import { kokoroDir } from '../config.ts';
import type { Config } from '../config.ts';
import { ProviderError } from '../errors.ts';
import { parseWav, trimSilence } from './wav.ts';
import type { Pcm } from './wav.ts';

export * from './wav.ts';

export type Speech = {
  /** Changes whenever output for the same text could change, so it belongs in cache keys. */
  engine: string;
  demo: boolean;
  voiceId(voice: Voice): string;
  costMicros(text: string): number;
  synthesize(text: string, voice: Voice): Promise<Pcm>;
};

/** Correctly timed silence. Lets the whole product run offline without a voice. */
function silent(): Speech {
  return {
    engine: 'silent@1',
    demo: true,
    voiceId: (v) => v,
    costMicros: () => 0,
    async synthesize(text) {
      const words = text.split(/\s+/).filter(Boolean).length;
      const sampleRate = 24000;
      return { samples: new Int16Array(Math.max(1, Math.round((words / 2.5) * sampleRate))), sampleRate };
    },
  };
}

type SherpaTts = {
  generateAsync(o: { text: string; sid: number; speed: number; enableExternalBuffer: boolean }): Promise<{
    samples: Float32Array;
    sampleRate: number;
  }>;
};
type Sherpa = { OfflineTts: { createAsync(config: unknown): Promise<SherpaTts> } };

/** Kokoro runs on this machine and is Apache-2.0 licensed. No text leaves the worker. */
function kokoro(config: Config): Speech {
  const speakers: Record<Voice, number> = { june: 3, theo: 6 };
  const speed = 0.8;
  const gap = 0.5;
  let engine: Promise<SherpaTts> | null = null;
  const load = () => {
    if (engine) return engine;
    const dir = kokoroDir(config.dataDir);
    const load = createRequire(path.join(config.root, 'apps/worker/package.json'));
    const sherpa = load('sherpa-onnx-node') as Sherpa;
    engine = sherpa.OfflineTts.createAsync({
      model: {
        kokoro: {
          model: path.join(dir, 'model.int8.onnx'),
          voices: path.join(dir, 'voices.bin'),
          tokens: path.join(dir, 'tokens.txt'),
          dataDir: path.join(dir, 'espeak-ng-data'),
        },
        numThreads: 2,
        provider: 'cpu',
        debug: false,
      },
      maxNumSentences: 1,
    });
    return engine;
  };
  return {
    engine: `kokoro-int8-en-v0_19@${speed}/${gap}`,
    demo: false,
    voiceId: (v) => `speaker-${speakers[v]}`,
    costMicros: () => 0,
    async synthesize(text, voice) {
      const tts = await load();
      // The model rushes from one sentence to the next, so each gets its own take and a breath after it.
      const parts: Int16Array[] = [];
      let sampleRate = 24000;
      for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
        if (!/[\p{L}\p{N}]/u.test(segment)) continue;
        const audio = await tts.generateAsync({ text: segment.trim(), sid: speakers[voice], speed, enableExternalBuffer: false });
        sampleRate = audio.sampleRate;
        const samples = Int16Array.from(audio.samples, (s) => Math.max(-32768, Math.min(32767, Math.round(s * 32767))));
        if (parts.length) parts.push(new Int16Array(Math.round(gap * sampleRate)));
        parts.push(trimSilence({ samples, sampleRate }).samples);
      }
      if (parts.length === 0) throw new ProviderError('speech_no_words', false);
      const samples = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        samples.set(p, at);
        at += p.length;
      }
      return { samples, sampleRate };
    },
  };
}

function google(config: Config, fetcher: typeof fetch): Speech {
  const voices: Record<Voice, string> = { june: 'en-US-Neural2-F', theo: 'en-US-Neural2-D' };
  const rate = 0.92;
  return {
    engine: `google-neural2@${rate}`,
    demo: false,
    voiceId: (v) => voices[v],
    costMicros: (text) => text.length * 16,
    async synthesize(text, voice) {
      const res = await fetcher('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': config.GOOGLE_TTS_API_KEY! },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'en-US', name: voices[voice] },
          audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000, speakingRate: rate },
        }),
        signal: AbortSignal.timeout(30_000),
      }).catch(() => {
        throw new ProviderError('speech_unreachable', true);
      });
      if (!res.ok) throw new ProviderError(`speech_http_${res.status}`, res.status === 429 || res.status >= 500);
      const { audioContent } = (await res.json()) as { audioContent: string };
      return parseWav(Buffer.from(audioContent, 'base64'));
    },
  };
}

export function createSpeech(config: Config, fetcher: typeof fetch = fetch): Speech {
  if (config.drivers.speech === 'google') return google(config, fetcher);
  if (config.drivers.speech === 'kokoro') return kokoro(config);
  return silent();
}
