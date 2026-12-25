// Draws the two-hand piece as sheet music, right hand on top and left hand below.
(function () {
  'use strict';
  const { NOTES, LEVELS, HAIRPINS, BARS } = window.PianoPiece;
  const TOP = 26;             // room above the right-hand staff for note names
  const BASS = 98;            // where the left-hand staff starts
  const ROW = 180;
  const MIDDLE = 85;          // where loudness markings go, between the staves
  const LETTERS = 'CDEFGAB';
  const TREBLE = 'M7 50C6 58 18 58 16 46L11 -6C10 -15 16 -21 18 -13C20 -1 1 11 1 26C1 44 24 45 24 31C24 18 7 19 7 30C7 34 9 37 13 38';
  const BASS_CLEF = 'M4 11C2 4 8 0 13 1C24 3 22 22 5 32';

  function svg(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Height of a note: 5 per line or space, measured from the top line of its staff.
  function height(n) {
    const step = LETTERS.indexOf(n.name[0]) + 7 * Number(n.name[1]);
    return n.hand === 'right' ? (38 - step) * 5 : BASS + (26 - step) * 5;   // top lines are F5 and A3
  }

  function draw({ perRow = 2, names = true } = {}) {
    const width = perRow * 160 + 20;
    const rows = Math.ceil(BARS / perRow);
    const root = svg('svg', { viewBox: `0 0 ${width} ${rows * ROW}`, class: 'sheet', role: 'img', 'aria-label': describe() });
    for (let row = 0; row < rows; row++) {
      const g = svg('g', { transform: `translate(0 ${row * ROW + TOP})` });
      root.append(g);
      const left = row === 0 ? 50 : 30;
      const barWidth = (width - left) / perRow;
      const from = row * perRow * 4;
      const to = from + perRow * 4;
      const placeOf = (at) => {
        const bar = Math.floor((at - from) / 4);
        return left + bar * barWidth + 14 + ((at - from - bar * 4) * (barWidth - 14)) / 4;
      };

      for (const y0 of [0, BASS]) {
        for (let y = y0; y <= y0 + 40; y += 10) g.append(svg('line', { x1: 0, x2: width, y1: y, y2: y, class: 'staff' }));
        if (row === 0) g.append(svg('text', { x: 31, y: y0 + 19, class: 'time' }, '4'), svg('text', { x: 31, y: y0 + 39, class: 'time' }, '4'));
      }
      g.append(svg('path', { d: TREBLE, class: 'clef' }), svg('path', { d: BASS_CLEF, class: 'clef', transform: `translate(0 ${BASS})` }));
      for (const y of [5, 15]) g.append(svg('circle', { cx: 25, cy: BASS + y, r: 1.8, class: 'mark' }));
      g.append(svg('line', { x1: 0.5, x2: 0.5, y1: 0, y2: BASS + 40, class: 'staff' }));
      for (let b = 0; b < perRow; b++) {
        const x = left + (b + 1) * barWidth - 0.5;
        g.append(svg('line', { x1: x, x2: x, y1: 0, y2: BASS + 40, class: 'staff' }));
        g.append(svg('text', { x: left + b * barWidth + 1, y: -17, class: 'barnumber' }, row * perRow + b + 1));
      }

      const here = NOTES.filter((n) => n.at >= from && n.at < to);
      drawRight(g, here.filter((n) => n.hand === 'right'), placeOf, names);
      drawLeft(g, here.filter((n) => n.hand === 'left'), placeOf, names);

      for (const l of LEVELS) {
        if (l.at >= from && l.at < to) g.append(svg('text', { x: placeOf(l.at), y: MIDDLE, class: 'dynamic' }, l.loud));
      }
      for (const h of HAIRPINS) drawHairpin(g, h, from, to, placeOf, width);
    }
    return root;
  }

  function head(g, x, y, beats) {
    g.append(svg('ellipse', { cx: x, cy: y, rx: 6, ry: 4.3, transform: `rotate(-20 ${x} ${y})`, class: beats >= 2 ? 'head open' : 'head' }));
  }

  function drawRight(g, notes, placeOf, names) {
    const spots = notes.map((n) => ({ n, x: placeOf(n.at), y: height(n) }));
    spots.forEach(({ n, x, y }, i) => {
      for (let line = 50; line <= y; line += 10) g.append(svg('line', { x1: x - 10, x2: x + 10, y1: line, y2: line, class: 'staff' }));
      head(g, x, y, n.beats);
      // Pairs of half-beat notes share a beam.
      let top = y - 31;
      if (n.beats === 0.5) {
        const first = n.at % 1 === 0;
        const other = spots[first ? i + 1 : i - 1];
        top = Math.min(y, other.y) - 29;
        if (first) g.append(svg('line', { x1: x + 5, x2: other.x + 6.2, y1: top + 1, y2: top + 1, class: 'beam' }));
      }
      g.append(svg('line', { x1: x + 5.6, x2: x + 5.6, y1: y - 1.5, y2: top, class: 'stem' }));
      if (n.staccato) g.append(svg('circle', { cx: x, cy: y + 9.5, r: 1.9, class: 'mark' }));
      if (n.accent) g.append(svg('path', { d: `M${x - 5} ${y + 14}L${x + 5} ${y + 17.5}L${x - 5} ${y + 21}`, class: 'accent' }));
      if (names) g.append(svg('text', { x, y: -9, class: 'letter' }, n.name[0]));
    });
    const slurs = {};
    spots.forEach((s) => { if (s.n.slur !== null) (slurs[s.n.slur] = slurs[s.n.slur] || []).push(s); });
    for (const group of Object.values(slurs)) {
      const a = group[0];
      const z = group[group.length - 1];
      const low = Math.max(...group.map((s) => s.y)) + 12;
      g.append(svg('path', { d: `M${a.x} ${a.y + 8}C${a.x + 10} ${low + 3} ${z.x - 10} ${low + 3} ${z.x} ${z.y + 8}`, class: 'slur' }));
    }
  }

  function drawLeft(g, notes, placeOf, names) {
    const chords = {};
    notes.forEach((n) => { (chords[n.at] = chords[n.at] || []).push(n); });
    for (const chord of Object.values(chords)) {
      const x = placeOf(chord[0].at);
      const ys = chord.map(height);
      chord.forEach((n, i) => {
        head(g, x, ys[i], n.beats);
        if (names) g.append(svg('text', { x: x + 14, y: ys[i] + 3.5, class: 'letter' }, n.name[0]));
      });
      if (chord[0].beats < 4) g.append(svg('line', { x1: x - 5.6, x2: x - 5.6, y1: Math.min(...ys) + 1.5, y2: Math.max(...ys) + 24, class: 'stem' }));
    }
  }

  // A hairpin can run over the end of a row, so each row draws its own part.
  function drawHairpin(g, h, from, to, placeOf, width) {
    const a = Math.max(h.from, from);
    const b = Math.min(h.to, to);
    if (a >= b) return;
    const x1 = placeOf(a) - (a === h.from ? 0 : 6);
    const x2 = b === to ? width - 5 : placeOf(b) - 17;
    const open = (at) => ((h.louder ? at - h.from : h.to - at) / (h.to - h.from)) * 5.5;
    const y = MIDDLE - 5;
    for (const side of [-1, 1]) g.append(svg('line', { x1, x2, y1: y + side * open(a), y2: y + side * open(b), class: 'stem' }));
  }

  function describe() {
    const words = { p: 'quiet', f: 'loud' };
    return Array.from({ length: BARS }, (_, b) => {
      const list = (hand) => NOTES.filter((n) => n.bar === b + 1 && n.hand === hand)
        .map((n) => n.name + (n.staccato ? ' short' : '') + (n.accent ? ' accented' : '')).join(', ');
      const level = LEVELS.find((l) => l.at === b * 4);
      const pin = HAIRPINS.find((h) => h.from === b * 4);
      return `Bar ${b + 1}: ${level ? `${words[level.loud]}, ` : ''}${pin ? `start getting ${pin.louder ? 'louder' : 'quieter'}, ` : ''}right hand ${list('right')}; left hand ${list('left')}`;
    }).join('. ');
  }

  window.PianoGrandStaff = { draw };
})();
