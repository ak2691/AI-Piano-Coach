// The two-hand test piece: every note, touch and loudness marking, so a recording can
// be checked against exactly what was written.
(function (root) {
  'use strict';

  // Frère Jacques, traditional, so free to use. The left hand and markings are our own.
  // Each entry: [notes, beats, touch]. Notes joined with + are played together.
  // Touch: '(' starts a slur, ')' ends it, '.' is staccato, '>' is an accent.
  const RIGHT = [
    [['C4', 1, '('], ['D4', 1], ['E4', 1], ['C4', 1, ')']],
    [['C4', 1, '.'], ['D4', 1, '.'], ['E4', 1, '.>'], ['C4', 1, '.']],
    [['E4', 1, '('], ['F4', 1], ['G4', 2, ')']],
    [['E4', 1, '('], ['F4', 1], ['G4', 2, ')']],
    [['G4', .5], ['A4', .5], ['G4', .5], ['F4', .5], ['E4', 1, '.'], ['C4', 1, '.']],
    [['G4', .5, '('], ['A4', .5], ['G4', .5], ['F4', .5], ['E4', 1], ['C4', 1, ')']],
    [['C4', 1, '('], ['G3', 1], ['C4', 2, ')']],
    [['C4', 1, '('], ['G3', 1], ['C4', 2, ')']],
  ];
  const LEFT = [
    [['C3+E3+G3', 4]],
    [['C3', 2], ['G3', 2]],
    [['C3', 2], ['E3+G3', 2]],
    [['C3', 2], ['E3+G3', 2]],
    [['C3+G3', 2], ['C3+G3', 2]],
    [['C3+G3', 2], ['C3+G3', 2]],
    [['C3', 4]],
    [['C3', 2], ['C3+E3', 2]],
  ];

  // Beats count from 0. A hairpin runs from the first beat up to the second.
  const LEVELS = [{ at: 0, loud: 'p' }, { at: 16, loud: 'f' }, { at: 28, loud: 'p' }];
  const HAIRPINS = [{ from: 8, to: 16, louder: true }, { from: 20, to: 28, louder: false }];

  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midiOf = (name) => STEP[name[0]] + 12 * (Number(name[1]) + 1);

  function read(bars, hand) {
    const notes = [];
    let group = null;
    let groups = 0;
    bars.forEach((bar, b) => {
      let at = b * 4;
      for (const [names, beats, touch = ''] of bar) {
        if (touch.includes('(')) group = groups++;
        for (const name of names.split('+')) {
          notes.push({
            hand, name, midi: midiOf(name), at, beats, bar: b + 1,
            staccato: touch.includes('.'), accent: touch.includes('>'), slur: group,
          });
        }
        if (touch.includes(')')) group = null;
        at += beats;
      }
    });
    return notes;
  }

  const NOTES = [...read(RIGHT, 'right'), ...read(LEFT, 'left')].sort((a, b) => a.at - b.at || a.midi - b.midi);

  // How loud a beat should be, from 0 (p) to 1 (f), gliding through the hairpins.
  function loudnessAt(at) {
    const pin = HAIRPINS.find((h) => at >= h.from && at < h.to);
    if (pin) {
      const done = (at - pin.from) / (pin.to - pin.from);
      return pin.louder ? done : 1 - done;
    }
    return LEVELS.filter((l) => l.at <= at).pop().loud === 'f' ? 1 : 0;
  }

  // The takes to record. Each one tests something different.
  const TAKES = [
    { id: 'plain', title: 'Plain', how: 'Ignore the markings. Play everything at one medium loudness.' },
    { id: 'marked-1', title: 'As marked', how: 'Follow the markings as well as you can.' },
    { id: 'marked-2', title: 'As marked, again', how: 'The same again. This shows how much two takes normally differ.' },
    { id: 'right-louder', title: 'Right hand louder', how: 'Ignore the markings. Make the tune clearly stand out over the left hand.' },
    { id: 'left-louder', title: 'Left hand louder', how: 'Ignore the markings. Make the left hand clearly louder than the tune.' },
    { id: 'mistakes', title: 'Two planned mistakes', how: 'Right hand, bar 4: play D instead of F. Left hand, bar 6: leave out the second chord.' },
  ];

  const api = { NOTES, LEVELS, HAIRPINS, TAKES, BARS: 8, loudnessAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoPiece = api;
})(typeof self !== 'undefined' ? self : this);
