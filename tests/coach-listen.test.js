// Checks everything around the network with simple made-up tones. The network itself is stood in
// for by a list of what it would say. tools/listen/measure.js checks the real thing in Chrome.
const test = require('node:test');
const assert = require('node:assert');
const { resample, cutLow, hear, decode, transcribe, RATE, WINDOW, KEYS } = require('../coach/listen.js');

const HOP = 256;
const freqOf = (midi) => 440 * 2 ** ((midi - 69) / 12);

// notes: [{ midi, start, end, loudness }]. Eight overtones that die away slowly, and quickly after the end.
function sound(notes, seconds, rate = RATE) {
  const out = new Float32Array(Math.round(seconds * rate));
  let seed = 1;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 48271) % 2147483647;
    out[i] = (seed / 2147483647 - 0.5) * 0.0004;
  }
  for (const n of notes) {
    const shape = Array.from({ length: 8 }, (_, i) => (i + 1) ** -1.3);
    const size = Math.sqrt(shape.reduce((s, x) => s + (x * x) / 2, 0));
    for (let i = Math.round(n.start * rate); i < out.length; i++) {
      const t = i / rate - n.start;
      const fade = Math.min(1, t / 0.003) * Math.exp(-t * 0.8) * (i / rate > n.end ? Math.exp(-(i / rate - n.end) / 0.05) : 1);
      if (t > 0.01 && fade < 1e-5) break;
      let x = 0;
      shape.forEach((a, h) => {
        const stretch = Math.sqrt(1 + Math.exp(0.0926 * n.midi - 13.64) * (h + 1) ** 2);
        x += a * Math.sin(2 * Math.PI * freqOf(n.midi) * (h + 1) * stretch * t + h);
      });
      out[i] += (x / size) * 10 ** (n.loudness / 20) * fade;
    }
  }
  return out;
}

// What the network would answer. claims: [{ midi, start, end, on, ring }]
function answers(claims, seconds) {
  const count = Math.ceil((seconds * RATE) / HOP);
  const frames = new Float32Array(count * KEYS);
  const onsets = new Float32Array(count * KEYS);
  for (const { midi, start, end, on = 0.9, ring = 0.8 } of claims) {
    const first = Math.round((start * RATE) / HOP);
    onsets[first * KEYS + midi - 21] = on;
    for (let f = first; f < Math.min(count, (end * RATE) / HOP); f++) frames[f * KEYS + midi - 21] = ring;
  }
  return { count, frames, onsets };
}

const note = (midi, start, end, loudness = -20) => ({ midi, start, end, loudness });
const run = (notes, seconds, ghosts = [], options = {}) =>
  decode(sound(notes, seconds), answers([...notes, ...ghosts], seconds), options).notes;

test('changing the sample rate keeps times and removes sounds that would fold down', () => {
  for (const rate of [44100, 48000]) {
    const click = new Float32Array(rate);
    click[rate / 2] = 1;
    const out = resample(click, rate, RATE);
    assert.strictEqual(out.length, RATE);
    assert.ok(Math.abs(out.indexOf(Math.max(...out)) - RATE / 2) <= 1);
    const level = (freq) => {
      const x = resample(Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * freq * i) / rate)), rate, RATE);
      return Math.sqrt(x.slice(2000, -2000).reduce((s, v) => s + v * v, 0) / (x.length - 4000));
    };
    assert.ok(Math.abs(level(1000) - Math.SQRT1_2) < 0.01);
    assert.ok(level(14000) < 0.005);
  }
});

test('the windows join up with no drift, even in a long take', async () => {
  // A stand-in network that answers "how loud is the first sample of each step".
  const samples = Float32Array.from({ length: RATE * 60 }, (_, i) => (i % HOP === 0 ? i / HOP + 1 : 0));
  const stub = async (input) => {
    assert.strictEqual(input.length, WINDOW);
    const rows = new Float32Array(172 * KEYS);
    for (let f = 0; f < 172; f++) rows[f * KEYS] = input[f * HOP] || 0;
    return { frames: rows, onsets: rows };
  };
  const progress = [];
  const { count, onsets } = await hear(samples, stub, (p) => progress.push(p));
  for (let f = 0; f < count; f++) assert.strictEqual(onsets[f * KEYS], f + 1);
  assert.strictEqual(progress[progress.length - 1], 1);
});

test('starts are finer than the network\'s and ends come from the sound', () => {
  const truth = [note(60, 0.503, 0.8), note(62, 1.007, 1.5), note(64, 1.511, 2.3)];
  const got = run(truth, 3);
  assert.deepStrictEqual(got.map((n) => n.midi), [60, 62, 64]);
  got.forEach((n, i) => {
    assert.ok(Math.abs(n.start - truth[i].start) < 0.01, `start ${n.start}`);
    assert.ok(Math.abs(n.end - truth[i].end) < 0.06, `end ${n.end}`);
    assert.ok(n.endSure);
  });
});

test('loudness is measured per note, also inside a chord with shared overtones', () => {
  // Heard alone first, then together, as in real pieces.
  const truth = [note(48, 0.5, 0.9, -20), note(55, 1, 1.4, -20), note(60, 1.5, 1.9, -20),
    note(48, 2, 2.8, -26), note(55, 2, 2.8, -26), note(60, 2, 2.8, -16)];
  const got = run(truth, 3.5);
  assert.strictEqual(got.length, 6);
  const base = got[0].loudness;
  got.forEach((n) => {
    const real = truth.find((t) => t.midi === n.midi && Math.abs(t.start - n.start) < 0.05);
    assert.ok(Math.abs(n.loudness - base - (real.loudness + 20)) < 3, `${n.midi} ${n.loudness - base}`);
  });
});

test('overtones claimed as notes are dropped, but a real octave stays', () => {
  const ghost = { midi: 60, start: 0.5, end: 0.9, on: 0.85, ring: 0.36 };
  assert.deepStrictEqual(run([note(48, 0.5, 1.2)], 2, [ghost], { expected: [48, 60] }).map((n) => n.midi), [48]);
  assert.deepStrictEqual(run([note(48, 0.5, 1.2), note(60, 0.5, 1.2)], 2).map((n) => n.midi), [48, 60]);
});

test('expected notes never hide a wrong note that was really played', () => {
  const got = run([note(60, 0.5, 0.9), note(61, 1, 1.4), note(64, 1.5, 1.9)], 2.5, [], { expected: [60, 62, 64] });
  assert.deepStrictEqual(got.map((n) => n.midi), [60, 61, 64]);
});

test('expected helps a doubtful note', () => {
  const soft = { ...note(62, 1, 1.4, -34), on: 0.36, ring: 0.42 };
  const played = [note(60, 0.5, 0.9), soft, note(64, 1.5, 1.9)];
  assert.deepStrictEqual(run(played, 2.5).map((n) => n.midi), [60, 64]);
  assert.deepStrictEqual(run(played, 2.5, [], { expected: [60, 62, 64] }).map((n) => n.midi), [60, 62, 64]);
});

test('one press claimed twice is one note, a repeated key is two', () => {
  const echo = { midi: 60, start: 0.62, end: 0.9, on: 0.6 };
  assert.strictEqual(run([note(60, 0.5, 1)], 1.5, [echo]).length, 1);
  const twice = run([note(60, 0.5, 0.72), note(60, 0.75, 1.1)], 2);
  assert.strictEqual(twice.length, 2);
  assert.ok(twice[0].end <= twice[1].start);
});

test('a note that rings to the end of the take has no sure end', () => {
  const [n] = run([note(60, 0.5, 9)], 2);
  assert.strictEqual(n.endSure, false);
  assert.ok(n.end > 1.8);
});

test('silence, very short takes and noise give no notes', () => {
  const empty = (samples) => decode(samples, answers([], samples.length / RATE)).notes;
  assert.deepStrictEqual(empty(new Float32Array(0)), []);
  assert.deepStrictEqual(empty(new Float32Array(500)), []);
  // Zeros first, then room noise, which looks like a start to the network.
  const noise = sound([], 2);
  noise.fill(0, 0, RATE);
  assert.deepStrictEqual(decode(noise, answers([{ midi: 60, start: 1, end: 1.1, on: 0.5, ring: 0.2 }], 2)).notes, []);
});

test('sound below the piece is removed and its lowest note is kept', () => {
  const change = (freq) => {
    const x = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * freq * i) / RATE));
    const size = (s) => Math.sqrt(s.slice(RATE / 2).reduce((sum, v) => sum + v * v, 0));
    return 20 * Math.log10(size(cutLow(x, RATE, 48)) / size(x));
  };
  assert.ok(Math.abs(change(130.8)) < 1, 'C3, the lowest note');
  assert.ok(Math.abs(change(440)) < 0.1, 'a higher note');
  assert.ok(change(60) < -15, 'a low thump');
});

test('transcribing before loading is refused', async () => {
  await assert.rejects(transcribe(new Float32Array(100), 44100, {}), /load/);
});
