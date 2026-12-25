// Matching to the tune and judging against markings, in a noisy fake room.
const test = require('node:test');
const assert = require('node:assert');
const { analyze } = require('../analysis.js');
const { TUNE, match, makeMarks, loudnessRange, checkProblem, judge, feedback } = require('../tune.js');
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

const contrast = TUNE.map((t) => ({ loud: ['ff', 'mf', 'pp', 'ff'][t.bar - 1], touch: t.bar === 1 ? 'legato' : 'staccato', group: t.bar }));

test('a take that is louder overall than the loudness check still passes', () => {
  const m = listen({ seed: 6, level: (_, i) => 2 * LEVEL[contrast[i].loud], held: (i) => (contrast[i].touch === 'staccato' ? 0.3 : 1.03) }).matched;
  const r = judge(m, contrast, range);
  assert.ok(r.shift > 3, String(r.shift));
  assert.ok(r.loud.ok >= 13, JSON.stringify(r.loud));
});

test('ignoring the loudness markings does not pass', () => {
  for (const level of [LEVEL.pp, LEVEL.mf, LEVEL.ff]) {
    const r = judge(listen({ seed: 7, level, held: 0.5 }).matched, contrast, range);
    assert.ok(r.loud.ok <= 9, JSON.stringify(r.loud));
  }
});

// Hand-made results, for faults seen in real takes.
const byHand = (sounds, fall = 100) => {
  const db = new Array(1800).fill(-75);
  sounds.forEach(([start, loudness, , held]) => {
    for (let f = 0; f < 100; f++) {
      const level = f < held * 100 ? loudness : loudness - (f - held * 100) * fall / 100;
      db[Math.round(start * 100) + f] = Math.max(-75, level);
    }
  });
  return match({ seconds: 18, noiseDb: -75, curve: { step: 0.01, db },
    notes: sounds.map(([start, loudness, midi]) => ({ start, loudness, midi })) });
};

test('a note heard in two parts is measured from its loud start', () => {
  const sounds = TUNE.map((t) => [1 + t.at, -40, t.midi, 0.4]);
  const parts = sounds.flatMap((s, i) => (i > 10 ? [[s[0], s[1], null, 0.4], [s[0] + 0.12, -55, s[2], 0], [s[0] + 0.45, -62, s[2], 0]] : [s]));
  const m = byHand(sounds);
  const db = new Array(1800).fill(-75);
  sounds.forEach(([start]) => { for (let f = 0; f < 40; f++) db[Math.round(start * 100) + f] = -40; });
  const split = match({ seconds: 18, noiseDb: -75, curve: { step: 0.01, db }, notes: parts.map(([start, loudness, midi]) => ({ start, loudness, midi })) });
  assert.deepStrictEqual(split.notes.map((n) => n.start), m.notes.map((n) => n.start));
  assert.ok(split.notes.every((n) => n.loudness === -40));
});

test('a low thump on a tune note does not make it missed or wrong', () => {
  const m = byHand(TUNE.map((t, i) => [1 + t.at, -40, i === 9 ? 40 : t.midi, 0.4]));
  assert.strictEqual(m.found, 14);
  assert.ok(!m.notes[9].wrong);
});

test('a smooth note that dies away is unsure, but one let go early is too short', () => {
  const smooth = TUNE.map((t) => ({ loud: 'ff', touch: 'legato', group: t.bar }));
  const touch = (fall) => judge(byHand(TUNE.map((t) => [1 + t.at, -40, t.midi, 0.2]), fall), smooth, null).notes[1].touch.result;
  assert.strictEqual(touch(45), 'unsure');
  assert.strictEqual(touch(300), 'too short');
});

const played = (loud, touch = {}) => feedback(judge(perform(contrast, 8, { loud: TUNE.map((t) => loud[t.bar]), touch: TUNE.map((t) => touch[t.bar]) }), contrast, range), contrast);

test('playing as marked gets good comments in every bar', () => {
  const f = played({});
  assert.deepStrictEqual(f.bars.map((b) => b.loud.result), Array(4).fill('good'));
  assert.deepStrictEqual(f.bars.map((b) => b.touch.result), Array(4).fill('good'));
  assert.deepStrictEqual(f.contrast, { levels: ['pp', 'mf', 'ff'], alike: [], swapped: [] });
});

test('comments point at the bar that was wrong, and near misses are gentle', () => {
  const loudQuiet = played({ 3: 'ff' });
  assert.strictEqual(loudQuiet.bars[2].loud.result, 'off');
  assert.deepStrictEqual(loudQuiet.contrast.swapped, [['pp', 'mf']]);
  const near = played({ 2: 'ff' });
  assert.strictEqual(near.bars[1].loud.result, 'close');
  assert.deepStrictEqual(near.contrast.alike, [['mf', 'ff']]);
  assert.strictEqual(played({}, { 2: 'legato' }).bars[1].touch.result, 'off');
});

test('one odd note does not spoil the comment for its bar', () => {
  const marked = perform(contrast, 9);
  marked.notes[5].loudness += 12;
  assert.strictEqual(feedback(judge(marked, contrast, range), contrast).bars[1].loud.result, 'good');
});

test('comments cope with missed notes and no loudness check', () => {
  const m = perform(contrast, 9);
  [8, 9, 10].forEach((i) => { m.notes[i] = null; });
  const f = feedback(judge(m, contrast, range), contrast);
  assert.strictEqual(f.bars[2].loud.result, 'unsure');
  assert.strictEqual(f.bars[2].touch.result, 'unsure');
  assert.strictEqual(feedback(judge(m, contrast, null), contrast).contrast, null);
});

test('a loudness check must be the whole tune at one level', () => {
  for (const level of [LEVEL.pp, LEVEL.ff]) assert.strictEqual(checkProblem(listen({ level, held: 0.85, seed: 13 }).matched), null);
  assert.match(checkProblem(perform(contrast, 14)), /quiet and loud/);
  const short = listen({ level: LEVEL.pp, held: 0.85, seed: 13 }).matched;
  assert.match(checkProblem({ ...short, found: 11 }), /not heard/);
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
