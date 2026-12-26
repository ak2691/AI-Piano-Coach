const test = require('node:test');
const assert = require('node:assert');
const midi = require('../coach/midi.js');
const { createTake, loudnessOf } = midi;
const T0 = 5000;
const ON = 0x90;
const OFF = 0x80;

test('press and release become one note with times in seconds', () => {
  const take = createTake(T0);
  take.message([ON, 60, 80], T0 + 500);
  take.message([OFF, 60, 0], T0 + 900);
  assert.deepStrictEqual(take.finish(T0 + 2000), {
    source: 'midi', startedAt: T0, seconds: 2, warnings: [],
    notes: [{ midi: 60, start: 0.5, end: 0.9, loudness: loudnessOf(80), sure: 1, endSure: true }],
  });
});

test('velocity 0 is a release', () => {
  const take = createTake(T0);
  take.message([ON, 60, 80], T0);
  take.message([ON, 60, 0], T0 + 300);
  const { notes } = take.finish(T0 + 1000);
  assert.strictEqual(notes.length, 1);
  assert.strictEqual(notes[0].end, 0.3);
});

test('the pedal does not change when the key was let go', () => {
  const take = createTake(T0);
  take.message([0xb0, 64, 127], T0);
  take.message([ON, 60, 80], T0 + 100);
  take.message([OFF, 60, 64], T0 + 200);
  take.message([0xb0, 64, 0], T0 + 900);
  const { notes } = take.finish(T0 + 1000);
  assert.strictEqual(notes[0].end, 0.2);
  assert.strictEqual(notes[0].endSure, true);
});

test('a second press without a release closes the first', () => {
  const take = createTake(T0);
  take.message([ON, 60, 80], T0);
  take.message([ON, 60, 70], T0 + 400);
  take.message([OFF, 60, 0], T0 + 800);
  const { notes } = take.finish(T0 + 1000);
  assert.deepStrictEqual(notes.map((n) => [n.start, n.end, n.endSure]), [[0, 0.4, false], [0.4, 0.8, true]]);
});

test('notes held at stop, and keys already down at the start', () => {
  const take = createTake(T0);
  take.message([ON, 48, 80], T0 - 100);
  take.message([OFF, 48, 0], T0 + 100);
  take.message([ON, 60, 80], T0 + 200);
  const { notes } = take.finish(T0 + 1000);
  assert.deepStrictEqual(notes.map((n) => [n.midi, n.end, n.endSure]), [[60, 1, false]]);
});

test('chords come out low to high and short messages are ignored', () => {
  const take = createTake(T0);
  take.message([0xfe], T0);
  take.message([ON, 64, 80], T0 + 10);
  take.message([ON, 60, 80], T0 + 10);
  assert.deepStrictEqual(take.finish(T0 + 100).notes.map((n) => n.midi), [60, 64]);
});

test('one press sent through two ports counts once', () => {
  const take = createTake(T0);
  take.message([ON, 60, 80], T0 + 10, 'a');
  take.message([ON, 60, 80], T0 + 11, 'b');
  take.message([OFF, 60, 0], T0 + 300, 'a');
  take.message([OFF, 60, 0], T0 + 301, 'b');
  assert.strictEqual(take.finish(T0 + 500).notes.length, 1);
});

test('faster keys are louder, and doubling the speed is about 12 dB', () => {
  assert.ok(Math.abs(loudnessOf(100) - loudnessOf(50) - 12) < 0.1);
});

test('the browser side: refuse, plug, play, unplug', async () => {
  const setNavigator = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true });
  setNavigator({});
  assert.strictEqual(midi.supported(), false);
  await assert.rejects(midi.connect(), /microphone/);
  assert.throws(() => midi.start(), /Connect/);

  setNavigator({ requestMIDIAccess: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } });
  await assert.rejects(midi.connect(), /Allow MIDI/);

  const input = { id: 'x', type: 'input', name: 'My piano', state: 'connected' };
  const access = { inputs: new Map([['x', input]]) };
  setNavigator({ requestMIDIAccess: async () => access });
  const seen = [];
  assert.deepStrictEqual(await midi.connect((s) => seen.push(s.inputs)), { inputs: ['My piano'] });
  const rec = midi.start();
  input.onmidimessage({ data: [ON, 60, 80], timeStamp: performance.now() });
  input.state = 'disconnected';
  access.onstatechange({ port: input });
  const got = rec.stop();
  assert.strictEqual(got.notes.length, 1);
  assert.strictEqual(got.notes[0].endSure, false);
  assert.match(got.warnings[0], /unplugged/);
  assert.deepStrictEqual(seen, [[]]);
  assert.strictEqual(rec.stop(), got);
});
