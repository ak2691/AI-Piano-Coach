// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { analyze } = require('../analysis.js');
const { play } = require('./synth.js');

const styles = {
  normal: { held: 0.85 },
  short: { held: 0.3 },
  smooth: { held: 1.03 },
  quiet: { held: 0.85, level: 0.03 },
  loud: { held: 0.85, level: 0.3 },
  growing: { held: 0.85, level: (x) => 0.03 * Math.pow(10, x) },
};

for (const [name, opts] of Object.entries(styles)) {
  for (const seed of [1, 2, 3]) {
    test(`${name} (${seed}): finds every note, with the right pitch and time`, () => {
      const take = play({ ...opts, seed });
      const { notes } = analyze(take.samples, take.sampleRate);
      assert.deepStrictEqual(notes.map((n) => n.midi), take.notes.map((n) => n.midi));
      notes.forEach((n, i) => {
        const off = Math.abs(n.start - take.notes[i].start);
        assert.ok(off < 0.04, `note ${i} is ${Math.round(off * 1000)} ms off`);
      });
    });
  }
}

test('copes with faster playing, other sample rates and an echoey room', () => {
  for (const opts of [{ beat: 0.28 }, { sampleRate: 44100 }, { echo: 0.7, echoSeconds: 0.7, held: 0.3 }]) {
    const take = play({ held: 0.85, ...opts, seed: 5 });
    const { notes } = analyze(take.samples, take.sampleRate);
    assert.deepStrictEqual(notes.map((n) => n.midi), take.notes.map((n) => n.midi), JSON.stringify(opts));
  }
});

test('silence and plain noise contain no notes', () => {
  const silent = analyze(new Float32Array(48000 * 2), 48000);
  assert.strictEqual(silent.notes.length, 0);
  assert.ok(silent.warnings.length);
  const hiss = play({ level: 0, seed: 9 });
  assert.strictEqual(analyze(hiss.samples, hiss.sampleRate).notes.length, 0);
});

test('warns when the recording is distorted', () => {
  const take = play({ level: 3 });
  const clipped = take.samples.map((x) => Math.max(-1, Math.min(1, x)));
  assert.ok(analyze(clipped, take.sampleRate).warnings.some((w) => w.includes('distorted')));
});

test('silence while the microphone starts or stops does not add notes', () => {
  for (const level of [0.03, 0.15]) {
    const take = play({ level, beat: 0.25, seed: 2 });
    const padded = new Float32Array(take.samples.length + 48000);
    padded.set(take.samples, 24000);
    const r = analyze(padded, take.sampleRate);
    assert.strictEqual(r.notes.length, 14);
    assert.ok(Math.abs(r.summary.growth) < 3, `growth ${r.summary.growth}`);
    assert.ok(r.noiseDb > -80, `room noise ${r.noiseDb}`);
  }
});
