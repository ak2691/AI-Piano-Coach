const test = require('node:test');
const assert = require('node:assert');
const { keyAt, fingersFor, keyShapes, goodCorners } = require('../coach/hands.js');
const { take, score } = require('../tools/hands/simulate.js');

const flat = { corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], lowMidi: 60, highMidi: 71 };
const midiAt = (cal, x, y) => { const k = keyAt(cal, { x, y }); return k && k.midi; };

test('finds white and black keys, black ones only in the far part', () => {
  assert.equal(midiAt(flat, 0.5 / 7, 0.9), 60);
  assert.equal(midiAt(flat, 0.9 / 7, 0.3), 61);
  assert.equal(midiAt(flat, 0.9 / 7, 0.8), 60);
  assert.equal(midiAt(flat, 2.9 / 7, 0.3), 64); // no black key between E and F
  assert.equal(midiAt(flat, 6.5 / 7, 0.9), 71);
  assert.equal(keyAt(flat, { x: 1.1, y: 0.5 }), null);
  assert.equal(keyShapes(flat).length, 12);
});

test('finds keys through a turned, slanted camera', () => {
  for (const view of ['tilted', 'rotated', 'far']) {
    const { calibration } = take(3, { view });
    for (const shape of keyShapes(calibration)) {
      const [, , c, d] = shape.points; // the near end of the key
      const [a] = shape.points;
      const spot = { x: (c.x + d.x) / 2 * 0.9 + a.x * 0.1, y: (c.y + d.y) / 2 * 0.9 + a.y * 0.1 };
      assert.equal(midiAt(calibration, spot.x, spot.y), shape.midi);
    }
  }
});

test('rejects crossed or mirrored corners', () => {
  const [a, b, c, d] = flat.corners;
  assert.ok(goodCorners([a, b, c, d]));
  assert.ok(goodCorners([c, d, a, b])); // seen from the far side
  assert.ok(!goodCorners([b, a, d, c]));
  assert.ok(!goodCorners([a, c, b, d]));
});

// Seeds here were never used while writing the code.
const takes = (from, options) => Array.from({ length: 5 }, (_, i) => take(from + i, options));
for (const [name, options] of Object.entries({
  above: {}, tilted: { view: 'tilted' }, rotated: { view: 'rotated' }, 'from the far side': { view: 'far' },
  'one hand': { view: 'tilted', hands: 'right' }, '15 pictures a second': { view: 'tilted', fps: 15 },
  'sound out of step': { view: 'tilted', offset: 60 }, 'labels swapped': { view: 'tilted', swap: 0.5 },
})) {
  test(`names the right finger: ${name}`, () => {
    const r = score(takes(9000, options), fingersFor);
    assert.ok(r.sureAccuracy >= 0.97, `right when sure ${r.sureAccuracy}`);
    assert.ok(r.sureShare >= 0.85, `sure of ${r.sureShare}`);
  });
}

test('stays honest when tracking is poor', () => {
  const r = score(takes(9100, { view: 'rotated', fps: 15, noise: 5, drop: 0.2, hidden: 0.2, swap: 0.5 }), fingersFor);
  assert.ok(r.sureAccuracy >= 0.94, `right when sure ${r.sureAccuracy}`);
});

test('says it cannot tell when no finger is near, no hand is seen or there is no picture', () => {
  const t = take(9200, { hands: 'right' });
  const none = (frames, calibration, notes) => fingersFor(frames, calibration, notes, t.startedAt)
    .forEach((a) => { assert.equal(a.finger, null); assert.equal(a.hand, null); assert.ok(a.sure < 0.4); });
  none([], t.calibration, t.notes);
  none(t.frames.map((f) => ({ t: f.t, hands: [] })), t.calibration, t.notes);
  none(t.frames.map((f) => ({ ...f, t: f.t + 60000 })), t.calibration, t.notes);
  none(t.frames, t.calibration, [{ midi: 38, start: 1, end: 1.4 }]);
  none(t.frames, null, t.notes);
  assert.deepEqual(fingersFor(t.frames, t.calibration, [], t.startedAt), []);
});

test('keeps the order of the notes it was given', () => {
  const t = take(9300, {});
  const back = [...t.notes].reverse();
  const answers = fingersFor(t.frames, t.calibration, back, t.startedAt);
  assert.deepEqual(answers.map((a) => a.index), back.map((_, i) => i));
  assert.ok(answers.filter((a) => a.finger === back[a.index].finger).length > back.length * 0.9);
});
