// Real takes from a phone on a music stand, as the coach heard them. Every written note was played
// and nothing else, so an extra or missing note is the coach's own mistake.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parse, section } = require('../coach/score.js');
const { assess } = require('../coach/assess.js');

const score = parse(fs.readFileSync(path.join(__dirname, '../pieces/frere-jacques.musicxml'), 'utf8'));
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// The copied text doesn't say which lengths were sure in these, so none are.
function take(text) {
  const notes = text.split(' | ').map((t) => {
    const [, step, sharp, octave, start, length, loudness, unsure] = /^([A-G])(#?)(\d)@([\d.]+) ([\d.]+)s (-\d+)dB(\??)$/.exec(t.trim());
    return { midi: STEPS[step] + (sharp ? 1 : 0) + 12 * (Number(octave) + 1), start: Number(start), end: Number(start) + Number(length), loudness: Number(loudness), sure: unsure ? 0.4 : 0.8, endSure: false };
  });
  return { source: 'mic', startedAt: 0, seconds: notes[notes.length - 1].end + 0.5, notes, warnings: [] };
}
const FOUR = 'C4@0.60 0.05s -57dB | C3@0.60 2.02s -62dB | E3@0.62 3.71s -56dB | G3@0.63 1.64s -68dB | E4@0.66 0.05s -58dB | D4@1.70 1.42s -54dB | E4@2.74 0.05s -65dB | C4@3.74 0.05s -57dB | C3@4.84 1.55s -57dB | C4@4.84 0.27s -55dB | D4@5.93 0.43s -54dB | G3@7.03 1.71s -53dB | E4@7.03 0.80s -64dB | C4@8.18 0.82s -53dB | C3@9.31 1.99s -50dB | C4@9.31 0.05s -56dB | E4@9.31 0.15s -59dB | E5@9.31 0.05s -60dB? | F4@10.51 0.47s -61dB | G4@11.57 0.05s -46dB | G3@11.57 1.58s -53dB | E3@11.57 2.23s -52dB | E4@13.75 0.17s -62dB | C3@13.76 1.20s -51dB | C4@13.76 0.05s -50dB | F4@14.93 1.09s -56dB | E3@15.97 1.72s -50dB | G4@15.97 0.11s -46dB | E4@15.97 1.17s -59dB | G3@15.97 1.72s -50dB | C3@15.97 0.06s -54dB? | E2@17.75 0.07s -43dB';
const TWO = 'E4@0.60 0.70s -54dB | C3@0.60 1.87s -49dB | C4@0.60 0.05s -47dB | F4@1.49 0.90s -58dB | E3@2.33 1.93s -50dB | G3@2.34 0.75s -49dB | G4@2.34 0.67s -43dB | E4@4.02 0.16s -51dB | C3@4.02 0.95s -48dB | C4@4.02 0.05s -47dB | F4@4.89 0.94s -56dB | C3@4.97 1.49s -53dB | G2@5.69 0.09s -47dB | E3@5.70 1.49s -48dB | G4@5.70 1.48s -41dB | G3@5.71 0.83s -53dB | C3@7.01 0.15s -49dB';

for (const [name, text, fromBar] of [['bars 1 to 4', FOUR, 1], ['bars 3 to 4', TWO, 3]]) {
  test(`${name} played right on the music stand: nothing missing, nothing extra`, () => {
    const report = assess(section(score, { fromBar, toBar: 4 }), take(text));
    assert.ok(report.ok);
    assert.deepStrictEqual(report.notes.filter((n) => n.status !== 'right'), []);
    assert.deepStrictEqual(report.extras, []);
    assert.strictEqual(report.skills.notes.result, 'good');
  });

  test(`${name}: a key that really was extra is still noticed`, () => {
    const performance = take(text);
    const beside = performance.notes.find((n) => n.midi === 65);       // brushes F sharp while playing F
    performance.notes.push({ ...beside, midi: 66, start: beside.start + 0.3, end: beside.start + 0.5 });
    performance.notes.sort((a, b) => a.start - b.start);
    const report = assess(section(score, { fromBar, toBar: 4 }), performance);
    assert.deepStrictEqual(report.extras.map((e) => e.midi), [66]);
    assert.match(report.skills.notes.detail.join(' '), /also heard F sharp/);
  });
}
