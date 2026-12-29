import { ProviderError } from '../errors.ts';

export type Pcm = { samples: Int16Array; sampleRate: number };

/** Reads mono 16-bit PCM, the only format the pipeline accepts. */
export function parseWav(wav: Buffer): Pcm {
  const bad = () => new ProviderError('speech_bad_audio', false);
  if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF') throw bad();
  let sampleRate = 0;
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = wav.toString('latin1', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      const mono16 = wav.readUInt16LE(at + 8) === 1 && wav.readUInt16LE(at + 10) === 1 && wav.readUInt16LE(at + 22) === 16;
      if (!mono16) throw bad();
      sampleRate = wav.readUInt32LE(at + 12);
    }
    if (id === 'data') {
      const body = wav.subarray(at + 8, Math.min(wav.length, at + 8 + size));
      const samples = new Int16Array(Math.floor(body.length / 2));
      for (let i = 0; i < samples.length; i++) samples[i] = body.readInt16LE(i * 2);
      if (!sampleRate || samples.length === 0) throw bad();
      return { samples, sampleRate };
    }
    at += 8 + size + (size % 2);
  }
  throw bad();
}

export function encodeWav({ samples, sampleRate }: Pcm): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0, 'latin1');
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8, 'latin1');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1');
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(samples[i]!, 44 + i * 2);
  return out;
}

const WINDOW = 0.01;

function loudness(pcm: Pcm): { rms: number[]; size: number; floor: number } {
  const size = Math.round(pcm.sampleRate * WINDOW);
  const rms: number[] = [];
  let peak = 0;
  for (let i = 0; i < pcm.samples.length; i += size) {
    let sum = 0;
    const end = Math.min(pcm.samples.length, i + size);
    for (let j = i; j < end; j++) sum += pcm.samples[j]! ** 2;
    const v = Math.sqrt(sum / (end - i));
    rms.push(v);
    peak = Math.max(peak, v);
  }
  return { rms, size, floor: peak * 0.03 };
}

/** Removes dead air at both ends so the timeline controls every pause. */
export function trimSilence(pcm: Pcm, keep = 0.05): Pcm {
  const { rms, size, floor } = loudness(pcm);
  const first = rms.findIndex((v) => v > floor);
  if (first === -1) return pcm;
  const last = rms.findLastIndex((v) => v > floor);
  const pad = Math.round(keep * pcm.sampleRate);
  return {
    sampleRate: pcm.sampleRate,
    samples: pcm.samples.slice(Math.max(0, first * size - pad), Math.min(pcm.samples.length, (last + 1) * size + pad)),
  };
}

/** Pauses long enough to be a breath between phrases, in seconds. */
export function findPauses(pcm: Pcm, min = 0.16): { at: number; length: number }[] {
  const { rms, floor } = loudness(pcm);
  const out: { at: number; length: number }[] = [];
  let start = -1;
  rms.forEach((v, i) => {
    if (v <= floor) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      const length = (i - start) * WINDOW;
      if (start > 0 && length >= min) out.push({ at: Number((start * WINDOW).toFixed(2)), length: Number(length.toFixed(2)) });
      start = -1;
    }
  });
  return out;
}
