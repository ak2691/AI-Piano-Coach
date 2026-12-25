// Checks the two-hand piece adds up, and draws it with a stand-in for the browser.
const test = require('node:test');
const assert = require('node:assert');
const piece = require('../piece.js');
const { NOTES, BARS, HAIRPINS, loudnessAt } = piece;

const node = (tag) => ({
  tag, kids: [], attrs: {}, textContent: '',
  setAttribute(k, v) { this.attrs[k] = v; },
  append(...kids) { this.kids.push(...kids); },
});
global.document = { createElementNS: (_, tag) => node(tag) };
global.window = { PianoPiece: piece };
require('../grand-staff.js');
const { draw } = global.window.PianoGrandStaff;
const all = (n) => [n, ...n.kids.flatMap(all)];

test('every bar is full in both hands', () => {
  for (const hand of ['right', 'left']) {
    for (let bar = 1; bar <= BARS; bar++) {
      const starts = new Map(NOTES.filter((n) => n.hand === hand && n.bar === bar).map((n) => [n.at, n.beats]));
      assert.strictEqual([...starts.values()].reduce((a, b) => a + b, 0), 4, `${hand} hand, bar ${bar}`);
    }
  }
});

test('the hands never need the same key at the same time', () => {
  for (const a of NOTES) {
    for (const b of NOTES) {
      if (a.hand === 'right' && b.hand === 'left' && a.midi === b.midi) {
        assert.ok(a.at + a.beats <= b.at || b.at + b.beats <= a.at, `${a.name} at beat ${a.at}`);
      }
    }
  }
});

test('the piece has every kind of marking', () => {
  assert.ok(NOTES.some((n) => n.staccato) && NOTES.some((n) => n.accent) && NOTES.some((n) => n.slur !== null));
  assert.deepStrictEqual(HAIRPINS.map((h) => h.louder), [true, false]);
});

test('loudness glides through the hairpins', () => {
  assert.deepStrictEqual([0, 8, 12, 16, 19, 24, 28].map(loudnessAt), [0, 0, 0.5, 1, 1, 0.5, 0]);
});

test('draws one head per note, with and without names', () => {
  for (const perRow of [2, 4]) {
    const parts = all(draw({ perRow }));
    assert.strictEqual(parts.filter((n) => n.tag === 'ellipse').length, NOTES.length);
    assert.strictEqual(parts.filter((n) => n.attrs.class === 'letter').length, NOTES.length);
    assert.ok(parts.every((n) => Object.values(n.attrs).every((v) => !/NaN|undefined/.test(v))));
  }
  assert.strictEqual(all(draw({ names: false })).filter((n) => n.attrs.class === 'letter').length, 0);
});
