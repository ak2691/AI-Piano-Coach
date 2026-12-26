// Plays notes with recordings of a real grand piano (Salamander, CC BY 3.0, Alexander Holm),
// so the listening code can be checked against sound whose right answers are known exactly.
// Needs ffmpeg and a folder of samples named like C4v3.flac, given in PIANO_SAMPLES.
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RATE = 48000;
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// The loudness (attack level in dB) each sample layer is used around.
const LAYERS = [[3, -34], [7, -27], [11, -21], [15, -15]];

function random(seed) {    // mulberry32: the same seed always gives the same take
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const floats = (raw) => new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));

const cache = new Map();
function loadSample(dir, name, layer) {
  const file = path.join(dir, `${name}v${layer}.flac`);
  if (cache.has(file)) return cache.get(file);
  const all = floats(execFileSync('ffmpeg',
    ['-v', 'error', '-i', file, '-t', '8', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }));
  let peak = 0;
  for (let i = 0; i < RATE; i++) peak = Math.max(peak, Math.abs(all[i]));
  let at = 0;              // where the sound really begins, so that `start` means the first sound
  while (Math.abs(all[at]) < peak * 0.05) at++;
  const data = all.subarray(Math.max(0, at - 96));
  let sum = 0;
  const from = Math.round(RATE * 0.02);
  const to = Math.round(RATE * 0.17);
  for (let i = from; i < to; i++) sum += data[i] ** 2;
  const sample = { data, level: 10 * Math.log10(sum / (to - from)) };
  cache.set(file, sample);
  return sample;
}

// notes: [{ midi, start, end, loudness }] in seconds and dB (about -36 soft to -12 loud).
// loudness is the level of the note's first moments, so the right answer is exact.
// options: sampleRate, samplesDir, seconds, gain (dB), echo (room sound compared to direct, 0..1), echoSeconds,
//          noise (dB level, or null), phone (small microphone: little bass), lead (s of pure zeros), seed,
//          thump (dB level of the knock a phone on the music stand feels as each key lands)
function render(notes, options = {}) {
  const dir = options.samplesDir || process.env.PIANO_SAMPLES;
  if (!dir) throw new Error('Set PIANO_SAMPLES to the folder of piano samples.');
  const names = [...new Set(fs.readdirSync(dir).map((f) => (/^([A-G]s?\d)v\d+\.flac$/.exec(f) || [])[1]).filter(Boolean))]
    .map((name) => ({ name, midi: STEP[name[0]] + (name[1] === 's' ? 1 : 0) + 12 * (Number(name.slice(-1)) + 1) }));
  const rnd = random(options.seed || 1);
  const seconds = options.seconds || Math.max(0, ...notes.map((n) => n.end)) + 1.5;
  let out = new Float32Array(Math.ceil(seconds * RATE));

  for (const note of notes) {
    const near = names.reduce((a, b) => (Math.abs(b.midi - note.midi) < Math.abs(a.midi - note.midi) ? b : a));
    const layer = LAYERS.reduce((a, b) => (Math.abs(b[1] - note.loudness) < Math.abs(a[1] - note.loudness) ? b : a))[0];
    const { data, level } = loadSample(dir, near.name, layer);
    const speed = 2 ** ((note.midi - near.midi) / 12);
    const gain = 10 ** ((note.loudness - level) / 20);
    // The damper stops high strings faster than low ones.
    const fade = 0.035 + 0.04 * Math.max(0, Math.min(1, (72 - note.midi) / 24));
    const again = notes.filter((n) => n.midi === note.midi && n.start > note.start).map((n) => n.start);
    const first = Math.round(note.start * RATE);
    const release = Math.round((Math.min(note.end, ...again) - note.start) * RATE);
    const last = release + Math.round(fade * 9 * RATE);
    for (let i = 0; i < last && first + i < out.length; i++) {
      const at = i * speed;
      const k = Math.floor(at);
      if (k + 1 >= data.length) break;
      const x = data[k] + (data[k + 1] - data[k]) * (at - k);
      out[first + i] += x * gain * (i > release ? Math.exp(-(i - release) / (fade * RATE)) : 1);
    }
  }

  if (options.echo) {
    // A room: scattered reflections that die away.
    const length = options.echoSeconds || 0.5;
    const taps = [];
    for (let t = 0.004; t < length; t += 0.0004 + 0.0016 * rnd()) {
      taps.push([Math.round(t * RATE), (rnd() < 0.5 ? -1 : 1) * 10 ** ((-3 * t) / length)]);
    }
    const power = Math.sqrt(taps.reduce((s, [, g]) => s + g * g, 0));
    const wet = out.slice();
    for (const [shift, g] of taps) {
      const scale = (g / power) * Math.sqrt(options.echo);
      for (let i = shift; i < out.length; i++) wet[i] += out[i - shift] * scale;
    }
    out = wet;
  }
  if (options.phone) {
    // Two gentle bass cuts and one treble cut, like a small phone microphone.
    const a = Math.exp((-2 * Math.PI * 130) / RATE);
    for (let pass = 0; pass < 2; pass++) {
      let px = 0;
      let py = 0;
      for (let i = 0; i < out.length; i++) { const x = out[i]; py = a * (py + x - px); px = x; out[i] = py; }
    }
    const b = 1 - Math.exp((-2 * Math.PI * 7000) / RATE);
    let y = 0;
    for (let i = 0; i < out.length; i++) { y += b * (out[i] - y); out[i] = y; }
  }
  if (options.thump !== undefined) {
    const size = 1.41 * 10 ** (options.thump / 20);
    for (const note of notes) {
      const first = Math.round(note.start * RATE);
      const turn = (2 * Math.PI * (84 + ((note.midi * 7) % 16))) / RATE;
      for (let i = 0; i < 0.25 * RATE && first + i < out.length; i++) {
        out[first + i] += size * Math.sin(turn * i) * Math.exp(-i / (0.06 * RATE)) * Math.min(1, i / (0.003 * RATE));
      }
    }
  }
  if (options.noise !== undefined && options.noise !== null) {
    // Room noise: half plain hiss, half rumble.
    const scale = 10 ** (options.noise / 20);
    let low = 0;
    for (let i = 0; i < out.length; i++) {
      const w = gauss(rnd);
      low = 0.97 * low + w * 0.243;
      out[i] += scale * 0.707 * (w + low);
    }
  }
  const gain = 10 ** ((options.gain || 0) / 20);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * gain));
  if (options.lead) out.fill(0, 0, Math.round(options.lead * RATE));

  const sampleRate = options.sampleRate || RATE;
  if (sampleRate !== RATE) {
    out = floats(execFileSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-',
      '-ar', String(sampleRate), '-f', 'f32le', '-'], { input: Buffer.from(out.buffer), maxBuffer: 1 << 28 }));
  }
  return { samples: out, sampleRate };
}

// A person playing a score: section or piece notes ({ midi, at, beats, hand, staccato, accent, slur }).
// options: seed, bpm, level (beat -> 0..1), lead (s before the first beat), jitter (s),
//          wrong ({ index, midi }), missing ([index])
function play(scoreNotes, options = {}) {
  const { seed = 1, bpm = 76, level = () => 0.5, lead = 0.6, jitter = 0.012, wrong = null, missing = [] } = options;
  const rnd = random(seed * 7919);
  const beat = 60 / bpm;
  const from = Math.min(...scoreNotes.map((n) => n.at));
  return scoreNotes.map((n, index) => {
    const slurred = n.slur !== null && n.slur !== undefined;
    const share = n.staccato ? 0.35 + 0.1 * rnd() : slurred ? 1 + 0.04 * rnd() : 0.85 + 0.08 * rnd();
    const start = lead + (n.at - from) * beat + Math.max(-2, Math.min(2, gauss(rnd))) * jitter;
    const loudness = -31 + 12 * level(n.at) + (n.hand === 'right' ? 3 : 0) + (n.accent ? 4 : 0) + gauss(rnd) * 1.2;
    if (missing.includes(index)) return null;
    return {
      midi: wrong && wrong.index === index ? wrong.midi : n.midi,
      start, end: start + n.beats * beat * share, loudness, touch: n.staccato ? 'short' : slurred ? 'long' : 'plain', beats: n.beats, index,
    };
  }).filter(Boolean).sort((a, b) => a.start - b.start || a.midi - b.midi);
}

function writeWav(file, { samples, sampleRate }) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24); out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, out);
}

module.exports = { render, play, writeWav, random };
