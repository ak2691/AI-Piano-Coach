// Checks the MusicXML reader and every built-in piece.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, section, levelAt } = require('../coach/score.js');
const { PIECES } = require('../coach/library.js');
const old = require('../piece.js');

const load = (p) => parse(fs.readFileSync(path.join(__dirname, '../coach', p.file), 'utf8'));
const wrap = (measures) => `<score-partwise><part id="P1">${measures}</part></score-partwise>`;
const note = (step, octave, duration, more = '', chord = '') =>
  `<note>${chord}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration>${more}</note>`;

test('Frère Jacques matches the tested two-hand piece', () => {
  const score = load(PIECES[0]);
  const pick = (n) => ({ hand: n.hand, midi: n.midi, at: n.at, beats: n.beats, bar: n.bar, staccato: n.staccato, accent: n.accent, slurred: n.slur !== null });
  assert.deepStrictEqual(score.notes.map(pick), old.NOTES.map(pick));
  assert.deepStrictEqual(score.hairpins, old.HAIRPINS);
  assert.deepStrictEqual(score.dynamics, old.LEVELS.map((l) => ({ at: l.at, mark: l.loud })));
});

for (const p of PIECES) {
  test(`${p.title} is complete and playable`, () => {
    const s = load(p);
    assert.strictEqual(s.bars.length, p.bars);
    assert.deepStrictEqual(s.warnings, []);
    assert.match(s.credit, /copyright/);
    for (const hand of ['right', 'left']) {
      for (const bar of s.bars) {
        const starts = new Map(s.notes.filter((n) => n.hand === hand && n.bar === bar.number).map((n) => [n.at, n.beats]));
        assert.strictEqual([...starts.values()].reduce((a, b) => a + b, 0), bar.beats, `${hand} bar ${bar.number}`);
      }
    }
    for (const a of s.notes) {
      assert.ok(a.finger, `${a.name} has a finger`);
      for (const b of s.notes) {
        if (a.hand === 'right' && b.hand === 'left' && b.midi === a.midi) {
          assert.ok(a.at + a.beats <= b.at || b.at + b.beats <= a.at, `hands clash in bar ${a.bar}`);
        }
        if (a.at !== b.at || a.hand !== b.hand || a.midi >= b.midi) continue;
        assert.ok(b.midi - a.midi <= 12, 'chord fits one hand');
        assert.ok(a.hand === 'right' ? a.finger < b.finger : a.finger > b.finger, `chord fingers in order, bar ${a.bar}`);
      }
    }
  });
}

test('sections keep places and carry the loudness marking in', () => {
  const part = section(load(PIECES[0]), { fromBar: 3, toBar: 4, hands: 'right' });
  assert.deepStrictEqual([part.from, part.to, part.notes.length], [8, 16, 6]);
  assert.deepStrictEqual(part.dynamics, [{ at: 8, mark: 'p' }]);
  assert.ok(levelAt(part, 8) < levelAt(part, 12) && levelAt(part, 12) < levelAt(part, 15.9));
});

test('ties, chords, rests, tuplets, pickups and grace notes', () => {
  const s = parse(wrap(
    `<measure implicit="yes"><attributes><divisions>6</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${note('G', 4, 6)}</measure>` +
    `<measure>${note('C', 5, 12)}${note('E', 5, 12, '', '<chord/>')}<note><grace/><pitch><step>A</step><octave>4</octave></pitch></note>` +
    `<note><rest/><duration>6</duration></note>${note('D', 5, 2)}${note('D', 5, 2)}${note('D', 5, 2)}</measure>` +
    `<measure>${note('B', 4, 24)}</measure>`));
  assert.strictEqual(s.bars[1].at, 1);
  assert.deepStrictEqual(s.notes.map((n) => [n.midi, Math.round(n.at * 100) / 100]), [[67, 0], [72, 1], [76, 1], [74, 4], [74, 4.33], [74, 4.67], [71, 5]]);
  assert.strictEqual(s.warnings.length, 1);
  const tied = parse(wrap(`<measure>${note('C', 4, 4, '<tie type="start"/>')}</measure><measure>${note('C', 4, 2, '<tie type="stop"/>')}</measure>`));
  assert.deepStrictEqual(tied.notes.map((n) => n.beats), [6]);
});

test('two single-staff parts are two hands', () => {
  const m = (o) => `<measure>${note('C', o, 4)}</measure>`;
  const s = parse(`<score-partwise><part>${m(5)}</part><part>${m(3)}</part></score-partwise>`);
  assert.deepStrictEqual(s.notes.map((n) => n.hand), ['left', 'right']);
});

test('bad files give a friendly error and never hang', () => {
  assert.throws(() => parse('hello'), /MusicXML/);
  assert.throws(() => parse('PK\u0003\u0004'), /compressed/);
  assert.throws(() => parse('<score-partwise></score-partwise>'), /no music/);
  assert.throws(() => parse(wrap('<measure/>')), /no notes/);
  assert.throws(() => parse('<'.repeat(100000)), /MusicXML/);
  assert.throws(() => parse('<!DOCTYPE a [<!ENTITY b "c">]><!--'), /MusicXML/);
});
