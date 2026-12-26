// Prints how often the finger answers are right on pretend hands.
// Usage: node tools/hands/report.js [first seed] [how many takes]
'use strict';
const { take, score } = require('./simulate.js');
const { fingersFor } = require('../../coach/hands.js');

const first = Number(process.argv[2] || 1);
const count = Number(process.argv[3] || 12);
const view = 'tilted';
const CASES = {
  'straight above': {}, tilted: { view }, rotated: { view: 'rotated' }, 'far side': { view: 'far' },
  'one hand': { view, hands: 'left' }, '15 fps': { view, fps: 15 }, 'dropped pictures': { view, drop: 0.35 },
  'fast, 130 bpm': { view, bpm: 130 }, 'noisy tracking': { view, noise: 6 }, 'hidden fingers': { view, hidden: 0.3 },
  'swapped labels': { view, swap: 0.5 }, 'sound 60 ms early': { view, offset: 60 }, 'sound 60 ms late': { view, offset: -60 },
  'all at once': { view: 'rotated', fps: 15, noise: 5, drop: 0.2, hidden: 0.2, swap: 0.5 },
};
const percent = (v) => (v * 100).toFixed(1).padStart(9) + '%';
console.log('case'.padEnd(18), 'notes', '     right', 'cannot tell', 'sure >= .6', 'right when sure');
for (const [name, options] of Object.entries(CASES)) {
  const r = score(Array.from({ length: count }, (_, i) => take(first + i, options)), fingersFor);
  console.log(name.padEnd(18), String(r.notes).padStart(5), percent(r.accuracy), percent(r.cannotTell), percent(r.sureShare), percent(r.sureAccuracy));
}
