/** Synthesizes the three original instrumentals. No samples or third-party recordings are used. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SR = 44100;

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Mix {
  l: Float32Array;
  r: Float32Array;
  constructor(readonly seconds: number) {
    this.l = new Float32Array(Math.ceil(seconds * SR));
    this.r = new Float32Array(this.l.length);
  }
  add(at: number, wave: Float32Array, gain: number, pan: number) {
    const start = Math.round(at * SR);
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < wave.length && start + i < this.l.length; i++) {
      if (start + i < 0) continue;
      this.l[start + i]! += wave[i]! * gl;
      this.r[start + i]! += wave[i]! * gr;
    }
  }
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function piano(midi: number, length: number, velocity: number, rand: () => number): Float32Array {
  const f = hz(midi);
  const release = 0.35;
  const out = new Float32Array(Math.ceil((length + release) * SR));
  const decay = 3.4 * 2 ** (-(midi - 60) / 22);
  const partials = Math.min(12, Math.floor(9000 / f));
  for (let k = 1; k <= partials; k++) {
    const freq = f * k * Math.sqrt(1 + 0.00035 * k * k);
    const amp = (k === 1 ? 1 : 0.62 / k ** 1.25) * Math.exp(-(k - 1) * (0.42 - velocity * 0.26));
    for (const detune of [-0.18, 0.21]) {
      const w = (2 * Math.PI * (freq + detune * Math.min(2, k * 0.6))) / SR;
      const phase = rand() * 6.28;
      const c = 2 * Math.cos(w);
      let y1 = Math.sin(phase - w);
      let y2 = Math.sin(phase - 2 * w);
      const fast = Math.exp(-1 / (SR * (decay / (0.9 + k * 0.5)) * 0.35));
      const slow = Math.exp(-1 / (SR * (decay / (0.9 + k * 0.28))));
      let a = amp * 0.3;
      let b = amp * 0.2;
      for (let i = 0; i < out.length; i++) {
        const y = c * y1 - y2;
        y2 = y1;
        y1 = y;
        out[i]! += y * (a + b);
        a *= fast;
        b *= slow;
      }
    }
  }
  let lp = 0;
  for (let i = 0; i < SR * 0.03; i++) {
    lp += (rand() * 2 - 1 - lp) * 0.08;
    out[i]! += lp * 0.25 * Math.exp(-i / (SR * 0.008)) * velocity;
  }
  const attack = SR * 0.004;
  const cut = length * SR;
  for (let i = 0; i < out.length; i++) {
    if (i < attack) out[i]! *= i / attack;
    if (i > cut) out[i]! *= Math.exp(-(i - cut) / (SR * 0.09));
    out[i]! *= velocity;
  }
  return out;
}

function pluck(midi: number, length: number, velocity: number, rand: () => number): Float32Array {
  const period = SR / hz(midi);
  const size = Math.floor(period);
  const frac = period - size;
  const buf = new Float32Array(size + 1);
  let lp = 0;
  for (let i = 0; i < buf.length; i++) buf[i] = lp += (rand() * 2 - 1 - lp) * (0.25 + velocity * 0.3);
  const out = new Float32Array(Math.ceil(length * SR));
  let p = 0;
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const a = buf[p]!;
    const b = buf[(p + 1) % buf.length]!;
    const v = a * (1 - frac) + b * frac;
    out[i] = v * velocity * Math.min(1, (out.length - i) / (SR * 0.2));
    buf[p] = (v * 0.52 + last * 0.48) * 0.9975;
    last = v;
    p = (p + 1) % buf.length;
  }
  return out;
}

function pad(midi: number, length: number, velocity: number, rand: () => number): Float32Array {
  const out = new Float32Array(Math.ceil((length + 1.6) * SR));
  const f = hz(midi);
  for (const detune of [0.9975, 1, 1.0028])
    for (let k = 1; k <= 6; k++) {
      const w = (2 * Math.PI * f * k * detune) / SR;
      const amp = 0.16 / k ** 2;
      const phase = rand() * 6.28;
      for (let i = 0; i < out.length; i++) out[i]! += Math.sin(phase + w * i) * amp;
    }
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 1.5) * Math.min(1, Math.max(0, (length + 1.6 - t) / 1.6));
    out[i]! *= env * env * velocity * (1 + 0.05 * Math.sin(t * 1.7));
  }
  return out;
}

function bell(midi: number, length: number, velocity: number): Float32Array {
  const out = new Float32Array(Math.ceil(length * SR));
  const f = hz(midi);
  for (const [ratio, amp, decay] of [[1, 0.6, 1.5], [2.0, 0.16, 0.9], [3.93, 0.12, 0.35], [6.8, 0.04, 0.14]] as const)
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      out[i]! += Math.sin(2 * Math.PI * f * ratio * t) * amp * Math.exp(-t / decay) * velocity * Math.min(1, t / 0.002);
    }
  return out;
}

function reverb(mix: Mix, wet: number, size: number) {
  const run = (input: Float32Array, spread: number) => {
    const out = new Float32Array(input.length);
    for (const d of [1557, 1617, 1491, 1422, 1277, 1356]) {
      const n = Math.round((d + spread) * size);
      const buf = new Float32Array(n);
      let lp = 0;
      for (let i = 0, p = 0; i < input.length; i++, p = (p + 1) % n) {
        const y = buf[p]!;
        lp = y * 0.6 + lp * 0.4;
        buf[p] = input[i]! + lp * 0.86;
        out[i]! += y / 6;
      }
    }
    for (const d of [225, 556, 441]) {
      const n = d + spread;
      const buf = new Float32Array(n);
      for (let i = 0, p = 0; i < out.length; i++, p = (p + 1) % n) {
        const b = buf[p]!;
        const x = out[i]!;
        out[i] = b - x * 0.5;
        buf[p] = x + b * 0.5;
      }
    }
    return out;
  };
  const wl = run(mix.l, 0);
  const wr = run(mix.r, 23);
  for (let i = 0; i < mix.l.length; i++) {
    mix.l[i] = mix.l[i]! + wl[i]! * wet;
    mix.r[i] = mix.r[i]! + wr[i]! * wet;
  }
}

function save(mix: Mix, file: string) {
  let peak = 0;
  for (let i = 0; i < mix.l.length; i++) peak = Math.max(peak, Math.abs(mix.l[i]!), Math.abs(mix.r[i]!));
  const pcm = Buffer.alloc(mix.l.length * 4);
  for (let i = 0; i < mix.l.length; i++) {
    const fade = Math.min(1, (mix.l.length - i) / (SR * 4));
    pcm.writeInt16LE(Math.round((mix.l[i]! / peak) * 0.8 * 32767 * fade), i * 4);
    pcm.writeInt16LE(Math.round((mix.r[i]! / peak) * 0.8 * 32767 * fade), i * 4 + 2);
  }
  const tmp = path.join(tmpdir(), `mf-${process.pid}.pcm`);
  writeFileSync(tmp, pcm);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(SR), '-ac', '2', '-i', tmp,
    '-af', 'highpass=f=35,loudnorm=I=-18:TP=-2:LRA=9', '-ar', '44100', '-b:a', '128k', '-map_metadata', '-1', '-bitexact', file]);
  rmSync(tmp);
}

const LENGTH = 126;

function kitchenLight(file: string) {
  const rand = rng(11);
  const mix = new Mix(LENGTH);
  const bar = (60 / 66) * 4;
  const chords = [[50, 57, 62, 66], [49, 57, 61, 64], [47, 54, 59, 62], [43, 55, 59, 62], [42, 57, 62, 66], [43, 50, 59, 62], [40, 55, 59, 64], [45, 52, 57, 61]];
  const melodies: [number, number][][] = [
    [[0, 78], [2, 76], [3, 74]], [[0, 76], [2.5, 73]], [[0, 74], [2, 78]], [[0, 79], [1.5, 78], [3, 74]],
    [[0, 78], [2, 81]], [[0, 79], [2, 78], [3, 76]], [[0, 74], [2, 76]], [[0, 76]],
  ];
  const high: [number, number][][] = [
    [[0, 81], [1.5, 83], [3, 81]], [[0, 81], [2, 76]], [[0, 78], [1, 79], [2, 78]], [[0, 74], [3, 76]],
    [[0, 78], [2, 81]], [[0, 83], [2, 81], [3, 79]], [[0, 78], [2, 76]], [[0, 73], [2, 76]],
  ];
  for (let b = 0; b * bar < LENGTH; b++) {
    const c = chords[b % 8]!;
    const section = Math.floor(b / 8);
    const t = b * bar;
    const lean = () => (rand() - 0.5) * 0.018;
    mix.add(t + lean(), piano(c[0]! - 12 < 33 ? c[0]! : c[0]! - 12, bar * 1.05, 0.42, rand), 0.5, -0.25);
    [1, 2, 3, 2, 1, 2, 3].forEach((n, i) => {
      if (section === 0 && i % 2 === 1) return;
      mix.add(t + ((i + 1) * bar) / 8 + lean(), piano(c[n]!, bar * 0.8, 0.24 + rand() * 0.07, rand), 0.42, -0.1 + n * 0.08);
    });
    if (b < 2) continue;
    for (const [beat, note] of (section % 2 === 1 ? high : melodies)[b % 8]!)
      mix.add(t + (beat * bar) / 4 + lean(), piano(note, bar * 0.6, 0.44 + rand() * 0.1, rand), 0.5, 0.22);
  }
  reverb(mix, 0.42, 1.25);
  save(mix, file);
}

function longWayHome(file: string) {
  const rand = rng(29);
  const mix = new Mix(LENGTH);
  const bar = (60 / 74) * 4;
  const chords = [[43, 55, 59, 62], [40, 55, 59, 64], [48, 55, 60, 64], [50, 54, 57, 62], [43, 55, 59, 62], [47, 54, 59, 62], [48, 55, 60, 64], [50, 55, 57, 62]];
  const pattern = [0, 2, 3, 1, 2, 3, 2, 1];
  for (let b = 0; b * bar < LENGTH; b++) {
    const c = chords[b % 8]!;
    const t = b * bar;
    for (const n of c) mix.add(t - 0.3, pad(n, bar, 0.55, rand), 0.22, (n % 3) * 0.3 - 0.3);
    if (b >= 2)
      pattern.forEach((n, i) => {
        const note = n === 0 ? c[0]! : c[n]!;
        mix.add(t + (i * bar) / 8 + (rand() - 0.5) * 0.012, pluck(note, 2.4, n === 0 ? 0.8 : 0.5 + rand() * 0.15, rand), 0.42, 0.35 - n * 0.18);
      });
    if (b >= 8 && Math.floor(b / 8) % 2 === 1)
      ([[74, 0], [71, 2]] as const).forEach(([note, beat]) =>
        mix.add(t + (beat * bar) / 4, piano(note + (b % 4 === 2 ? 2 : 0), bar * 0.5, 0.34, rand), 0.35, 0.2));
  }
  reverb(mix, 0.5, 1.35);
  save(mix, file);
}

function sundayTable(file: string) {
  const rand = rng(47);
  const mix = new Mix(LENGTH);
  const beat = 60 / 88;
  const chords = [[41, 57, 60], [48, 58, 64], [50, 57, 62], [46, 58, 62], [41, 57, 60], [43, 58, 62], [48, 58, 64], [41, 57, 60]];
  const tune: number[][] = [[77, 0, 81], [79, 76, 0], [77, 0, 74], [74, 77, 0], [81, 0, 84], [82, 81, 79], [79, 76, 79], [77, 0, 0]];
  for (let b = 0; b * beat * 3 < LENGTH; b++) {
    const c = chords[b % 8]!;
    const t = b * beat * 3;
    mix.add(t, piano(c[0]!, beat * 3, 0.42, rand), 0.5, -0.2);
    for (const i of [1, 2]) for (const n of c.slice(1)) mix.add(t + i * beat + (rand() - 0.5) * 0.015, piano(n, beat * 0.9, 0.2, rand), 0.4, -0.05);
    if (b >= 4 && Math.floor(b / 8) % 4 !== 3)
      tune[b % 8]!.forEach((n, i) => n && mix.add(t + i * beat + (rand() - 0.5) * 0.02, bell(n, 3, 0.5), 0.34, 0.25));
  }
  reverb(mix, 0.4, 1.2);
  save(mix, file);
}

export function buildMusic(dir: string) {
  mkdirSync(dir, { recursive: true });
  kitchenLight(path.join(dir, 'kitchen-light.mp3'));
  longWayHome(path.join(dir, 'long-way-home.mp3'));
  sundayTable(path.join(dir, 'sunday-table.mp3'));
}
