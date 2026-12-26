// Shows a piece as sheet music with OpenSheetMusicDisplay, and adds what the coach needs:
// choosing bars, marking bars and notes, and a line that follows the music.
(function (root) {
  'use strict';
  const UNIT = 10;            // OpenSheetMusicDisplay's drawing unit, in pixels
  let library = null;

  function loadLibrary(baseUrl) {
    if (!library) {
      library = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${baseUrl}osmd/opensheetmusicdisplay.min.js`;
        script.onload = resolve;
        script.onerror = () => { library = null; reject(new Error('The sheet music couldn\'t be loaded. Check your connection and reload the page.')); };
        document.head.append(script);
      });
    }
    return library;
  }

  function el(tag, props = {}) {
    return Object.assign(document.createElement(tag), props);
  }

  function create(container, { baseUrl = '../vendor/' } = {}) {
    container.classList.add('score');
    const below = el('div', { className: 'score-below' });     // colors behind the notes
    const music = el('div', { className: 'score-music' });
    const above = el('div', { className: 'score-above' });     // buttons over each bar
    const line = el('div', { className: 'score-line', hidden: true });
    music.setAttribute('aria-hidden', 'true');
    container.replaceChildren(below, music, line, above);

    let osmd = null;
    let score = null;
    let boxes = [];           // where each bar is, in pixels
    let spots = [];           // where each beat with a note is
    let heads = new Map();    // drawn note heads by note id
    let range = null;
    let marks = {};
    let colors = new Map();
    let clicked = () => {};
    let width = 0;

    const handOf = (staff) => (staff === 0 ? 'right' : 'left');

    function measure() {
      const scale = UNIT * osmd.zoom;
      const ids = new Map(score.notes.map((n) => [`${n.hand}:${n.midi}:${n.at.toFixed(3)}`, n.id]));
      boxes = [];
      spots = [];
      heads = new Map();
      osmd.GraphicSheet.MeasureList.forEach((staves, b) => {
        const drawn = staves.filter(Boolean);
        if (!drawn.length) return;
        const first = drawn[0].PositionAndShape;
        const last = drawn[drawn.length - 1].PositionAndShape;
        const box = {
          bar: b + 1, left: first.AbsolutePosition.x * scale, top: (first.AbsolutePosition.y - 5) * scale,
          width: first.Size.width * scale, height: (last.AbsolutePosition.y - first.AbsolutePosition.y + 12.5) * scale,
        };
        boxes.push(box);
        drawn.forEach((m, staff) => {
          for (const entry of m.staffEntries) {
            for (const voice of entry.graphicalVoiceEntries) {
              for (const g of voice.notes) {
                const source = g.sourceNote;
                if (!source || source.isRest()) continue;
                const at = source.getAbsoluteTimestamp().RealValue * 4;
                spots.push({ at, x: entry.PositionAndShape.AbsolutePosition.x * scale, box });
                const id = ids.get(`${handOf(staff)}:${source.halfTone + 12}:${at.toFixed(3)}`);
                if (id !== undefined) heads.set(id, g.getNoteheadSVGs());
              }
            }
          }
        });
      });
      const seen = new Set();
      spots = spots.sort((a, b) => a.at - b.at).filter((s) => !seen.has(s.at.toFixed(3)) && seen.add(s.at.toFixed(3)));
    }

    const inRange = (bar) => !range || (bar >= range[0] && bar <= range[1]);
    const place = (node, b) => Object.assign(node.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });

    function paint() {
      below.replaceChildren(...boxes.map((b) => {
        const node = el('div', { textContent: b.bar, className: `score-bar ${inRange(b.bar) ? 'in' : 'out'} ${marks[b.bar] || ''}` });
        place(node, b);
        return node;
      }));
      [...above.children].forEach((node, i) => {
        node.classList.toggle('out', !inRange(boxes[i].bar));
        node.setAttribute('aria-pressed', String(inRange(boxes[i].bar)));
        node.setAttribute('aria-label', describe(boxes[i].bar));
      });
      for (const [id, nodes] of heads) {
        const color = colors.get(id) || '';
        for (const node of nodes) for (const shape of [node, ...node.querySelectorAll('*')]) shape.style.fill = color;
      }
    }

    function describe(bar) {
      const list = (hand) => score.notes.filter((n) => n.bar === bar && n.hand === hand).map((n) => n.name + (n.staccato ? ' short' : '')).join(' ');
      return `Bar ${bar}. Right hand ${list('right') || 'rests'}. Left hand ${list('left') || 'rests'}.${marks[bar] ? ' The coach has a note about this bar.' : ''}`;
    }

    function draw() {
      width = container.clientWidth;
      osmd.zoom = width < 560 ? 0.72 : 0.9;
      osmd.render();
      measure();
      above.replaceChildren(...boxes.map((b) => {
        const node = el('button', { type: 'button', onclick: (e) => clicked(b.bar, e.shiftKey) });
        place(node, b);
        return node;
      }));
      paint();
    }

    let waiting = 0;
    const observer = new ResizeObserver(() => {
      if (!score || Math.abs(container.clientWidth - width) < 4 || !container.clientWidth) return;
      clearTimeout(waiting);
      waiting = setTimeout(draw, 150);
    });
    observer.observe(container);

    return {
      async load(xmlText, parsed) {
        await loadLibrary(baseUrl);
        if (!osmd) {
          osmd = new root.opensheetmusicdisplay.OpenSheetMusicDisplay(music, {
            autoResize: false, backend: 'svg', drawTitle: false, drawCredits: false, drawPartNames: false,
            drawingParameters: 'compacttight', drawFingerings: true, drawMeasureNumbers: false, disableCursor: true,
          });
          Object.assign(osmd.EngravingRules, { PageTopMargin: 5, PageBottomMargin: 3, PageLeftMargin: 1, PageRightMargin: 1, MinimumDistanceBetweenSystems: 8 });
        }
        score = parsed;
        marks = {};
        colors = new Map();
        range = null;
        line.hidden = true;
        await osmd.load(xmlText);
        draw();
      },
      // Bars outside the part being practiced are faded.
      showBars(from, to) { range = [from, to]; paint(); },
      // { bar: 'look' } draws a mark around that bar.
      mark(next) { marks = next || {}; paint(); },
      colorNotes(next) { colors = next || new Map(); paint(); },
      cursorAt(beat) {
        if (beat === null || !spots.length) { line.hidden = true; return; }
        let i = spots.findIndex((s) => s.at > beat + 1e-6) - 1;
        if (i === -2) i = spots.length - 1;
        const here = spots[Math.max(0, i)];
        const next = spots[i + 1];
        // Slides towards the next note, or to the end of the bar before a new row.
        const end = next && next.box === here.box ? next.x : here.box.left + here.box.width;
        const until = next ? next.at : here.at + 1;
        const x = here.x + (end - here.x) * Math.max(0, Math.min(1, (beat - here.at) / (until - here.at)));
        line.hidden = false;
        Object.assign(line.style, { transform: `translateX(${x + 5}px)`, top: `${here.box.top}px`, height: `${here.box.height}px` });
      },
      onBarClick(fn) { clicked = fn; },
      resize: () => score && draw(),
      counts: () => ({ bars: boxes.length, heads: heads.size }),
    };
  }

  root.PianoScoreView = { create };
})(self);
