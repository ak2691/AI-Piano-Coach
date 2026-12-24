// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { analyze, compare } = require('../analysis.js');
const { play } = require('./synth.js');

const styles = {
  normal: { held: 0.85 },
  short: { held: 0.3 },
  smooth: { held: 1.03 },
  quiet: { held: 0.85, level: 0.03 },
  loud: { held: 0.85, level: 0.3 },
  growing: { held: 0.85, level: (x) => 0.03 * Math.pow(10, x) },
};

const summaries = (opts) => [1, 2].map((seed) => {
  const t = play({ ...opts, seed });
  return analyze(t.samples, t.sampleRate).summary;
});

test('short and smooth playing are clearly different', () => {
  const r = compare(summaries(styles.short).map((s) => s.length), summaries(styles.smooth).map((s) => s.length), 0.15);
  assert.strictEqual(r.result, 'clear');
});

test('quiet and loud playing are clearly different, about 20 dB apart', () => {
  const r = compare(summaries(styles.quiet).map((s) => s.loudness), summaries(styles.loud).map((s) => s.loudness), 3);
  assert.strictEqual(r.result, 'clear');
  assert.ok(Math.abs(r.difference - 20) < 3, `measured ${r.difference}`);
});

test('getting louder is measured, and normal playing is not mistaken for it', () => {
  const grow = summaries(styles.growing).map((s) => s.growth);
  const flat = summaries(styles.normal).map((s) => s.growth);
  assert.ok(grow.every((g) => g > 14 && g < 26), `growing: ${grow}`);
  assert.ok(flat.every((g) => Math.abs(g) < 3), `normal: ${flat}`);
});

test('the same style played twice is not called different', () => {
  const a = summaries(styles.normal);
  const b = [3, 4].map((seed) => {
    const t = play({ ...styles.normal, seed });
    return analyze(t.samples, t.sampleRate).summary;
  });
  assert.strictEqual(compare(a.map((s) => s.length), b.map((s) => s.length), 0.15).result, 'unclear');
  assert.strictEqual(compare(a.map((s) => s.loudness), b.map((s) => s.loudness), 3).result, 'unclear');
});
