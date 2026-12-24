// Matching to the tune and judging against markings, in a noisy fake room.
const test = require('node:test');
const assert = require('node:assert');
const { analyze } = require('../analysis.js');
const { TUNE, match, makeMarks, loudnessRange, judge } = require('../tune.js');
const { play, FRERE_JACQUES } = require('./synth.js');

const LEVEL = { pp: 0.03, mf: 0.06, ff: 0.13 };
// This room makes E and F weaker, and has a clock and noisy keys.
const room = { beat: 0.7, noise: 0.0004, knocks: 1.2, clicks: 0.03, tone: (m) => ({ 64: 0.6, 65: 0.55 }[m] || 1) };
const listen = (opts) => {
  const t = play({ ...room, ...opts });
  const result = analyze(t.samples, t.sampleRate);
  return { result, matched: match(result) };
};
const perform = (marks, seed, change = {}) => listen({
  seed,
  level: (_, i) => LEVEL[(change.loud && change.loud[i]) || marks[i].loud],
  held: (i) => (((change.touch && change.touch[i]) || marks[i].touch) === 'staccato' ? 0.3 : 1.03),
}).matched;
const range = loudnessRange(listen({ level: LEVEL.pp, held: 0.85, seed: 11 }).matched, listen({ level: LEVEL.ff, held: 0.85, seed: 12 }).matched);
const steady = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

test('finds the tune among clock ticks and key knocks', () => {
  for (const seed of [1, 2]) {
    const { result, matched } = listen({ held: 0.85, seed });
    assert.ok(result.notes.length > 14, 'this room should add extra sounds');
    assert.strictEqual(matched.found, 14);
    assert.ok(matched.notes.every((n) => !n.wrong));
    assert.ok(Math.abs(matched.beat - 0.7) < 0.05);
  }
});

test('playing exactly as marked passes, however the markings fall', () => {
  for (const [seed, changing] of [[1, 'bars'], [2, 'notes'], [3, 'notes']]) {
    const marks = makeMarks(changing, steady(seed));
    const r = judge(perform(marks, seed), marks, range);
    assert.strictEqual(r.right, 14);
    assert.ok(r.loud.judged >= 12 && r.loud.ok >= r.loud.judged - 1, JSON.stringify(r));
    assert.ok(r.touch.judged >= 6 && r.touch.ok >= r.touch.judged - 1, JSON.stringify(r));
  }
});

test('planted mistakes are caught in the right bar', () => {
  const marks = TUNE.map((t) => ({ loud: t.bar % 2 ? 'ff' : 'pp', touch: t.bar < 3 ? 'staccato' : 'legato', group: t.bar }));
  // Bar 1 played quietly, bar 2 held too long, bar 4 chopped short.
  const change = { loud: TUNE.map((t) => t.bar === 1 && 'pp'), touch: TUNE.map((t) => ({ 2: 'legato', 4: 'staccato' }[t.bar])) };
  const { notes } = judge(perform(marks, 4, change), marks, range);
  const results = (bar, key) => notes.filter((_, i) => TUNE[i].bar === bar).map((n) => n[key].result);
  assert.deepStrictEqual(results(1, 'loud'), Array(4).fill('too quiet'));
  assert.deepStrictEqual(results(1, 'touch'), Array(4).fill('ok'));
  assert.ok(results(2, 'touch').every((r) => r === 'too long' || r === 'unsure'), results(2, 'touch').join());
  assert.ok(results(2, 'touch').includes('too long'));
  assert.ok(results(3, 'loud').concat(results(3, 'touch')).every((r) => r === 'ok' || r === 'skip'));
  assert.ok(results(4, 'touch').slice(0, 2).every((r) => r === 'too short' || r === 'unsure'));
});

test('a missed note is reported, and does not shift the others', () => {
  const tune = FRERE_JACQUES.map((n, i) => (i === 6 ? [n[0], n[1], true] : n));
  const t = play({ ...room, clicks: 0, tune, level: (_, i) => (i === 6 ? 0 : 0.1), held: 0.85 });
  const m = match(analyze(t.samples, t.sampleRate));
  assert.strictEqual(m.found, 13);
  assert.strictEqual(m.notes[6], null);
});

test('a wrong note is reported', () => {
  const tune = FRERE_JACQUES.map((n, i) => (i === 10 ? [70, 2] : n));
  const m = listen({ tune, held: 0.85 }).matched;
  assert.deepStrictEqual(m.notes.map((n) => n.wrong).indexOf(true), 10);
});

test('a different tune is not accepted', () => {
  const tune = [67, 67, 69, 67, 72, 71, 67, 67, 69, 67, 74, 72].map((m) => [m, 1]);
  assert.strictEqual(listen({ tune, held: 0.85 }).matched, null);
});

test('stays quiet about loudness without a usable loudness check', () => {
  const marks = makeMarks('bars', steady(5));
  const matched = perform(marks, 5);
  assert.strictEqual(judge(matched, marks, null).loud.judged, 0);
  const flat = loudnessRange(matched, matched);
  assert.strictEqual(judge(matched, marks, flat).loud.judged, 0);
});

test('random markings always include both extremes and both touches', () => {
  for (let s = 1; s < 60; s++) {
    for (const changing of ['bars', 'notes']) {
      const marks = makeMarks(changing, steady(s * 7919));
      for (const v of ['pp', 'ff']) assert.ok(marks.some((m) => m.loud === v));
      for (const v of ['staccato', 'legato']) assert.ok(marks.some((m) => m.touch === v));
    }
  }
});
