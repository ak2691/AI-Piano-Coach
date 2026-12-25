// Draws the sheet music with a stand-in for the browser, to catch crashes.
const test = require('node:test');
const assert = require('node:assert');
const tune = require('../tune.js');

const node = (tag) => ({
  tag, kids: [], attrs: {}, textContent: '',
  setAttribute(k, v) { this.attrs[k] = v; },
  append(...kids) { this.kids.push(...kids); },
});
global.document = { createElementNS: (_, tag) => node(tag) };
global.window = { PianoTune: tune };
require('../sheet.js');
const { draw } = global.window.PianoSheet;
const all = (n) => [n, ...n.kids.flatMap(all)];
const results = (root) => all(root).filter((n) => /^result/.test(n.attrs.class || '')).map((n) => n.textContent);

const marks = tune.TUNE.map((t) => ({ loud: 'ff', touch: t.bar % 2 ? 'legato' : 'staccato', group: t.bar }));

test('draws the markings without results', () => {
  assert.deepStrictEqual(results(draw(marks)), []);
});

test('draws one loudness and one touch result per bar, and missed notes', () => {
  const notes = marks.map((_, i) => ({ missed: i === 5, loud: {}, touch: {} }));
  const bars = ['good', 'close', 'off', 'unsure'].map((result) => ({ loud: { result }, touch: { result } }));
  assert.deepStrictEqual(results(draw(marks, { notes }, bars)), ['✓', '✓', '–', '~', '~', '✕', '✕', '?', '?']);
});
