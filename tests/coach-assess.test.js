// Plants faults in made-up performances and checks the coach names them, and that it
// leaves good playing alone. Prints the rates, so changes to the limits can be compared.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, section } = require('../coach/score.js');
const { assess } = require('../coach/assess.js');
const { perform } = require('../coach/demo.js');
const { PIECES } = require('../coach/library.js');

const scores = PIECES.map((p) => parse(fs.readFileSync(path.join(__dirname, '../coach', p.file), 'utf8')));
const [frere, twinkle, ode, minuet] = scores.map((s) => section(s));
const EVERY = [frere, twinkle, ode, minuet];
const FIRST = Number(process.env.SEED || 1000);
const SEEDS = 12;

function rate(parts, options, check) {
  let hits = 0;
  let all = 0;
  const misses = [];
  for (const part of parts) {
    for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
      const bpm = part.tempo * (0.5 + 0.1 * (seed % 7));
      const report = assess(part, perform(part, { seed, bpm, ...options }));
      all++;
      if (check(report)) hits++;
      else if (misses.length < 3) {
        misses.push(`${part.title} ${seed}: ${report.ok ? `${report.tip.title} / ${Object.entries(report.skills).map(([k, s]) => `${k} ${s.result}`).join(', ')}` : report.reason}`);
      }
    }
  }
  return { share: hits / all, misses };
}
const results = (r) => Object.values(r.skills).map((s) => s.result);
const leftAlone = (r) => r.ok && r.stage === 'music' && !results(r).includes('off');
const praised = (r) => leftAlone(r) && !results(r).includes('close');
const spotted = (skill, cause) => (r) => r.ok && r.skills[skill].cause === cause && ['off', 'close'].includes(r.skills[skill].result);

const FAULTS = [
  ['flat-dynamics', EVERY, (r) => r.ok && ['off', 'close'].includes(r.skills.dynamics.result)],
  ['left-too-loud', EVERY, spotted('voicing', 'voicing')],
  ['staccato-too-long', [frere, ode, minuet], spotted('articulation', 'staccato')],
  ['legato-gaps', EVERY, spotted('articulation', 'legato')],
  ['uneven-rhythm', EVERY, (r) => r.ok && r.skills.rhythm.result === 'off'],
  ['rushing', EVERY, spotted('rhythm', 'drift')],
  ['pause', EVERY, spotted('rhythm', 'pause')],
  ['missed-notes', EVERY, (r) => r.ok && r.tip.skill === 'notes'],
  ['restart', EVERY, (r) => r.ok && r.restart && r.skills.notes.result !== 'off'],
];

for (const mic of [false, true]) {
  const how = mic ? 'mic' : 'exact';
  test(`good playing is left alone (${how})`, (t) => {
    const calm = rate(EVERY, { mic }, leftAlone);
    const kind = rate(EVERY, { mic }, praised);
    t.diagnostic(`no clear criticism ${calm.share.toFixed(2)}, nothing at all ${kind.share.toFixed(2)} ${kind.misses.join(' | ')}`);
    assert.ok(calm.share >= 0.95);
    assert.ok(kind.share >= (mic ? 0.6 : 0.95), 'gentle remarks');
  });
  for (const [fault, parts, check] of FAULTS) {
    test(`notices ${fault} (${how})`, (t) => {
      const { share, misses } = rate(parts, { mic, problems: [fault] }, check);
      t.diagnostic(`${fault} noticed ${share.toFixed(2)} ${share < 0.95 ? misses.join(' | ') : ''}`);
      assert.ok(share >= (mic ? 0.85 : 0.95));
    });
  }
}

test('one wrong note is named, with its bar', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const play = perform(ode, { seed });
    play.notes[play.notes.findIndex((n) => n.midi === 67 && n.start > 5)].midi = 69;
    const r = assess(ode, play);
    const wrong = r.notes.filter((n) => n.status === 'wrong');
    assert.strictEqual(wrong.length, 1);
    assert.deepStrictEqual(r.skills.notes.bars, [ode.notes.find((n) => n.id === wrong[0].id).bar]);
  }
});

test('refuses silence, another piece and random notes', () => {
  assert.strictEqual(assess(ode, { source: 'midi', notes: [] }).ok, false);
  assert.strictEqual(assess(minuet, perform(frere)).ok, false);
  assert.strictEqual(assess(frere, perform(minuet)).ok, false);
  for (let seed = 1; seed < 15; seed++) {
    const play = perform(twinkle, { seed });
    play.notes.forEach((n, i) => { n.midi = 48 + ((i * 7 + seed * 5 + ((i * i) % 11)) % 25); });
    assert.strictEqual(assess(twinkle, play).ok, false, `seed ${seed}`);
  }
});

test('stopping early, one hand and short sections are judged fairly', () => {
  const play = perform(ode, { seed: 4 });
  const stopped = assess(ode, { ...play, notes: play.notes.filter((n) => n.start < play.seconds / 2) });
  assert.ok(stopped.ok && stopped.stopped >= 6 && stopped.skills.notes.result === 'good');
  for (const score of scores) {
    for (const hands of ['right', 'left', 'both']) {
      for (let bar = 1; bar < score.bars.length; bar += 3) {
        const part = section(score, { fromBar: bar, toBar: bar + 1, hands });
        const r = assess(part, perform(part, { seed: bar }));
        assert.ok(r.ok && r.stage === 'music', `${score.title} ${hands} bar ${bar}: ${r.ok ? r.tip.title : r.reason}`);
        assert.ok(r.tip.suggest.fromBar >= part.fromBar && r.tip.suggest.toBar <= part.toBar);
      }
    }
  }
});

test('fingers: matching, different and unseen', () => {
  const play = perform(frere, { seed: 2 });
  const base = assess(frere, play);
  const finger = (change) => base.notes.filter((n) => n.played !== null).map((n) => {
    const w = frere.notes.find((o) => o.id === n.id);
    return { index: n.played, finger: change(w), hand: w.hand, sure: 0.9 };
  });
  assert.strictEqual(base.skills.fingering.result, 'none');
  assert.strictEqual(assess(frere, play, { fingers: finger((w) => w.finger) }).skills.fingering.result, 'good');
  const other = assess(frere, play, { fingers: finger((w) => (w.finger % 5) + 1) });
  assert.strictEqual(other.skills.fingering.result, 'off');
  assert.strictEqual(other.tip.skill, 'fingering');
  assert.strictEqual(assess(frere, play, { fingers: finger(() => null) }).skills.fingering.result, 'unsure');
});

test('is quick enough for a phone', () => {
  const from = process.hrtime.bigint();
  assess(minuet, perform(minuet));
  assert.ok(Number(process.hrtime.bigint() - from) / 1e6 < 1500);
});
