// Draws the four-bar tune as sheet music with its markings, and optionally the
// result for each note underneath.
(function () {
  'use strict';
  const { TUNE } = window.PianoTune;
  const W = 340;
  const TOP = 24;                 // room above the staff for the clef
  const STEPS = { 60: 50, 62: 45, 64: 40, 65: 35, 67: 30 };   // height on the staff
  const NAMES = { 60: 'C', 62: 'D', 64: 'E', 65: 'F', 67: 'G' };
  const CLEF = 'M7 50C6 58 18 58 16 46L11 -6C10 -15 16 -21 18 -13C20 -1 1 11 1 26C1 44 24 45 24 31C24 18 7 19 7 30C7 34 9 37 13 38';

  function svg(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const SYMBOL = { ok: ['✓', 'good'], unsure: ['?', 'unsure'], skip: ['', ''] };
  const symbol = (r) => SYMBOL[r] || ['✕', 'bad'];

  function draw(marks, judged) {
    const rowHeight = judged ? 152 : 116;
    const root = svg('svg', { viewBox: `0 0 ${W} ${rowHeight * 2}`, class: 'sheet', role: 'img', 'aria-label': describe(marks) });
    let shown = null;
    [[1, 2], [3, 4]].forEach((bars, row) => {
      const g = svg('g', { transform: `translate(0 ${row * rowHeight + TOP})` });
      root.append(g);
      for (let y = 0; y <= 40; y += 10) g.append(svg('line', { x1: 0, x2: W, y1: y, y2: y, class: 'staff' }));
      g.append(svg('path', { d: CLEF, class: 'clef' }));
      let left = 34;
      if (row === 0) {
        g.append(svg('text', { x: 40, y: 19, class: 'time' }, '4'), svg('text', { x: 40, y: 39, class: 'time' }, '4'));
        left = 58;
      }
      const barWidth = (W - left) / 2;
      const places = {};
      bars.forEach((bar, b) => {
        const x0 = left + b * barWidth;
        const x1 = x0 + barWidth;
        g.append(svg('line', { x1: x1 - 0.5, x2: x1 - 0.5, y1: 0, y2: 40, class: 'staff' }));
        const first = TUNE.findIndex((t) => t.bar === bar);
        TUNE.forEach((t, i) => {
          if (t.bar !== bar) return;
          const x = x0 + 16 + ((t.at - TUNE[first].at) * (barWidth - 12)) / 4;
          const y = STEPS[t.midi];
          const mark = marks[i];
          places[i] = { x, y };
          if (t.midi === 60) g.append(svg('line', { x1: x - 10, x2: x + 10, y1: 50, y2: 50, class: 'staff' }));
          g.append(svg('ellipse', { cx: x, cy: y, rx: 6, ry: 4.3, transform: `rotate(-20 ${x} ${y})`, class: t.beats === 2 ? 'head open' : 'head' }));
          g.append(svg('line', { x1: x + 5.6, x2: x + 5.6, y1: y - 1.5, y2: y - 31, class: 'stem' }));
          if (mark.touch === 'staccato') g.append(svg('circle', { cx: x, cy: y + 9.5, r: 1.9, class: 'mark' }));
          if (mark.loud !== shown) {
            g.append(svg('text', { x, y: 84, class: 'dynamic' }, mark.loud));
            shown = mark.loud;
          }
          if (judged) {
            const n = judged.notes[i];
            if (n.missed || n.wrong) {
              g.append(svg('text', { x, y: 103, class: 'result bad' }, n.missed ? '–' : '✕'));
            } else {
              ['loud', 'touch'].forEach((key, k) => {
                const [text, cls] = symbol(n[key].result);
                g.append(svg('text', { x, y: 103 + k * 17, class: `result ${cls}` }, text));
              });
            }
          }
        });
      });
      // One slur under each legato group.
      const groups = {};
      Object.keys(places).forEach((i) => {
        if (marks[i].touch === 'legato') (groups[marks[i].group] = groups[marks[i].group] || []).push(places[i]);
      });
      Object.values(groups).forEach((ps) => {
        const a = ps[0];
        const z = ps[ps.length - 1];
        const low = Math.max(...ps.map((p) => p.y)) + 16;
        g.append(svg('path', { d: `M${a.x} ${a.y + 8}C${a.x + 8} ${low + 4} ${z.x - 8} ${low + 4} ${z.x} ${z.y + 8}`, class: 'slur' }));
      });
      if (judged) {
        g.append(svg('text', { x: 0, y: 103, class: 'rowname' }, 'Loud'), svg('text', { x: 0, y: 120, class: 'rowname' }, 'Touch'));
      }
    });
    return root;
  }

  const WORDS = { pp: 'very quiet', mf: 'medium loud', ff: 'very loud', staccato: 'short', legato: 'smooth' };

  function describe(marks) {
    return [1, 2, 3, 4].map((bar) => `Bar ${bar}: ` + TUNE.map((t, i) => (t.bar === bar
      ? `${NAMES[t.midi]} ${WORDS[marks[i].loud]} ${WORDS[marks[i].touch]}` : null)).filter(Boolean).join(', ')).join('. ');
  }

  window.PianoSheet = { draw, describe, WORDS, NAMES };
})();
