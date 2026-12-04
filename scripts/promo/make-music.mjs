/**
 * Synthesises an original, royalty-free chill music bed (soft pad, bell arpeggio, sub bass,
 * light kick and shaker) as a 48 kHz stereo 16-bit WAV. No samples, no downloads.
 *
 * Usage: node make-music.mjs <out.wav> <durationSeconds>
 */
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';

const [, , OUT = 'music.wav', DUR_ARG = '36'] = process.argv;
const SR = 48000;
const DUR = Number(DUR_ARG);
const N = Math.ceil(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const BPM = 96;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;

const midi = (m) => 440 * 2 ** ((m - 69) / 12);
/** D major: Dmaj7 – Bm7 – Gmaj7 – A6sus. */
const CHORDS = [
  { root: 50, tones: [62, 66, 69, 73] },
  { root: 47, tones: [59, 62, 66, 69] },
  { root: 43, tones: [59, 62, 66, 67] },
  { root: 45, tones: [61, 64, 66, 69] },
];

let seed = 12345;
const noise = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
};

const add = (start, len, fn, pan = 0, gain = 1) => {
  const s0 = Math.max(0, Math.floor(start * SR));
  const s1 = Math.min(N, Math.floor((start + len) * SR));
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = s0; i < s1; i += 1) {
    const t = (i - s0) / SR;
    const v = fn(t);
    L[i] += v * gl;
    R[i] += v * gr;
  }
};

const TWO_PI = Math.PI * 2;
const bars = Math.ceil(DUR / BAR) + 1;
/** Intro (first bar) is pad + arp only; drums enter on bar 2; last ~3 s ring out on the tonic. */
const endStart = DUR - 3.6;

for (let b = 0; b < bars; b += 1) {
  const t0 = b * BAR;
  if (t0 > DUR) break;
  const isEnd = t0 >= endStart - 0.01;
  const chord = isEnd ? CHORDS[0] : CHORDS[b % CHORDS.length];
  const padLen = isEnd ? DUR - t0 + 0.1 : BAR + 1.2;

  // Pad: detuned sines with slow attack / release.
  for (const [k, note] of chord.tones.entries()) {
    const f = midi(note);
    add(
      t0,
      padLen,
      (t) => {
        const att = Math.min(1, t / 0.9);
        const rel = Math.min(1, Math.max(0, (padLen - t) / 1.2));
        const env = att * rel;
        const lfo = 1 + 0.003 * Math.sin(TWO_PI * 0.3 * t + k);
        return (
          env *
          (Math.sin(TWO_PI * f * lfo * t) * 0.6 +
            Math.sin(TWO_PI * f * 1.004 * t) * 0.4 +
            Math.sin(TWO_PI * f * 2 * t) * 0.08)
        );
      },
      (k - 1.5) * 0.35,
      0.045,
    );
  }

  // Sub bass on beats 1 and 3 (from bar 2).
  if (b >= 1) {
    const f = midi(chord.root - 12);
    for (const beat of isEnd ? [0] : [0, 2]) {
      const len = isEnd ? DUR - t0 : BEAT * 2;
      add(
        t0 + beat * BEAT,
        len,
        (t) => Math.min(1, t / 0.01) * Math.exp(-t * 1.6) * (Math.sin(TWO_PI * f * t) + 0.15 * Math.sin(TWO_PI * f * 2 * t)),
        0,
        0.16,
      );
    }
  }

  // Bell arpeggio: 8th notes, chord tones up an octave, ping-pong panned with an echo.
  if (!isEnd) {
    const pattern = [0, 1, 2, 3, 2, 1, 3, 2];
    for (let s = 0; s < 8; s += 1) {
      const note = chord.tones[pattern[s]] + 12;
      const f = midi(note);
      const st = t0 + s * (BEAT / 2);
      const pan = s % 2 === 0 ? -0.45 : 0.45;
      const bell = (t) =>
        Math.min(1, t / 0.004) *
        Math.exp(-t * 5.5) *
        (Math.sin(TWO_PI * f * t) + 0.25 * Math.sin(TWO_PI * f * 3.01 * t) * Math.exp(-t * 10));
      add(st, 1.0, bell, pan, 0.07);
      add(st + BEAT * 0.75, 1.0, bell, -pan, 0.028);
      add(st + BEAT * 1.5, 1.0, bell, pan, 0.012);
    }
  } else if (t0 < DUR) {
    // Final shimmer: a slow rolled tonic chord.
    for (const [k, note] of [62, 66, 69, 73, 74].entries()) {
      const f = midi(note + 12);
      add(t0 + k * 0.12, DUR - t0, (t) => Math.exp(-t * 1.2) * Math.sin(TWO_PI * f * t), (k - 2) * 0.3, 0.05);
    }
  }

  // Soft kick on beats 1 & 3, shaker on off-beats (bar 2 onwards, not on the end card).
  if (b >= 1 && !isEnd) {
    for (const beat of [0, 2]) {
      add(
        t0 + beat * BEAT,
        0.35,
        (t) => {
          const f = 48 + 70 * Math.exp(-t * 30);
          return Math.exp(-t * 9) * Math.sin(TWO_PI * f * t);
        },
        0,
        0.22,
      );
    }
    for (let s = 0; s < 8; s += 1) {
      if (s % 2 === 0) continue;
      let lp = 0;
      add(
        t0 + s * (BEAT / 2),
        0.09,
        (t) => {
          const n = noise();
          const hp = n - lp;
          lp = lp * 0.6 + n * 0.4;
          return Math.exp(-t * 55) * hp;
        },
        0.25,
        0.03,
      );
    }
  }
}

// Gentle soft clip + normalise to -3 dBFS peak (loudness is set later with loudnorm).
let peak = 0;
for (let i = 0; i < N; i += 1) {
  L[i] = Math.tanh(L[i] * 1.2);
  R[i] = Math.tanh(R[i] * 1.2);
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const g = 0.7 / (peak || 1);
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0);
buf.writeUInt32LE(36 + N * 4, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i += 1) {
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
}
writeFileSync(OUT, buf);
console.log(`wrote ${OUT} (${DUR}s)`);
