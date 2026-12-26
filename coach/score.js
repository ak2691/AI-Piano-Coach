// Reads MusicXML into a plain list of notes and markings. Works in the browser and in Node.
(function (root) {
  'use strict';
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const LEVEL = { ppp: 0, pp: 0, p: 0.2, mp: 0.4, mf: 0.6, f: 0.8, ff: 1, fff: 1 };
  const MAX_SIZE = 8e6;
  const near = (a, b) => Math.abs(a - b) < 1e-6;

  // ---- XML ----
  const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
  const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITY[e] || all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

  // Just enough XML for MusicXML. Nothing in the file is ever run or fetched.
  function readXml(text) {
    const top = { tag: '', attrs: {}, kids: [], text: '' };
    const open = [top];
    let at = 0;
    while (at < text.length) {
      const lt = text.indexOf('<', at);
      if (lt < 0) break;
      const here = open[open.length - 1];
      if (lt > at) here.text += decode(text.slice(at, lt));
      const skip = text.startsWith('<!--', lt) ? '-->' : text.startsWith('<?', lt) ? '?>' : null;
      if (skip) {
        const end = text.indexOf(skip, lt);
        if (end < 0) break;
        at = end + skip.length;
        continue;
      }
      const gt = text.indexOf('>', lt);
      if (gt < 0) break;
      if (text.startsWith('<!', lt)) {
        // A DOCTYPE may hold its own list in square brackets.
        const list = text.slice(lt, gt).includes('[') ? text.indexOf(']', lt) : lt;
        const end = list < 0 ? -1 : text.indexOf('>', list);
        if (end < 0) break;
        at = end + 1;
        continue;
      }
      const body = text.slice(lt + 1, gt);
      at = gt + 1;
      if (body[0] === '/') { if (open.length > 1) open.pop(); continue; }
      const tag = body.split(/[\s/]/, 1)[0];
      const node = { tag, attrs: {}, kids: [], text: '' };
      for (const m of body.slice(tag.length).matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[m[1]] = decode(m[2] ?? m[3]);
      here.kids.push(node);
      if (!body.endsWith('/')) open.push(node);
    }
    return top;
  }
  const kid = (node, tag) => (node ? node.kids.find((k) => k.tag === tag) : undefined);
  const kids = (node, tag) => (node ? node.kids.filter((k) => k.tag === tag) : []);
  const textOf = (node, tag) => { const k = kid(node, tag); return k ? k.text.trim() : ''; };
  const numberOf = (node, tag, other = 0) => { const n = parseFloat(textOf(node, tag)); return Number.isFinite(n) ? n : other; };
  const has = (node, tag) => !!kid(node, tag);

  // ---- MusicXML ----
  function parse(xmlText) {
    const text = String(xmlText);
    if (text.startsWith('PK')) throw new Error('This is a compressed .mxl file. Export it as uncompressed MusicXML and try again.');
    if (text.length > MAX_SIZE) throw new Error('This file is too big for the coach.');
    const xml = readXml(text);
    const doc = kid(xml, 'score-partwise');
    if (!doc) throw new Error('This doesn\'t look like a MusicXML file the coach can read.');
    const warnings = new Set();
    const parts = kids(doc, 'part');
    if (!parts.length) throw new Error('This file has no music in it.');
    if (parts.length > 2) warnings.add('Only the first two parts are used.');

    const score = { title: '', composer: '', credit: '', tempo: null, meter: null, totalBeats: 0, bars: [], notes: [], dynamics: [], hairpins: [], warnings: [] };
    score.title = textOf(kid(doc, 'work'), 'work-title') || textOf(doc, 'movement-title') || 'Untitled';
    const about = kid(doc, 'identification');
    const maker = kids(about, 'creator').find((c) => c.attrs.type === 'composer');
    score.composer = maker ? maker.text.trim() : '';
    score.credit = textOf(about, 'rights');

    let groups = 0;
    parts.slice(0, 2).forEach((part, p) => {
      let divisions = 1;
      let transpose = 0;
      let start = 0;
      let bar = { beats: 4, unit: 4 };
      const slurs = {};
      const ties = {};
      const wedges = {};

      const readAttributes = (e) => {
        divisions = numberOf(e, 'divisions', divisions) || divisions;
        const time = kid(e, 'time');
        if (time && has(time, 'beats')) {
          const next = { beats: textOf(time, 'beats').split('+').reduce((a, b) => a + Number(b), 0) || 4, unit: numberOf(time, 'beat-type', 4) || 4 };
          if (score.meter && !p && (next.beats !== bar.beats || next.unit !== bar.unit)) warnings.add('The time signature changes during this piece.');
          bar = next;
          if (!score.meter) score.meter = next;
        }
        const move = kid(e, 'transpose');
        if (move) transpose = numberOf(move, 'chromatic') + 12 * numberOf(move, 'octave-change');
      };

      const readDirection = (e, now) => {
        const at = now + numberOf(e, 'offset') / divisions;
        const sound = e.tag === 'sound' ? e : kid(e, 'sound');
        if (sound && sound.attrs.tempo && score.tempo === null) score.tempo = Number(sound.attrs.tempo) || null;
        for (const type of kids(e, 'direction-type')) {
          for (const d of kids(type, 'dynamics')) for (const mark of d.kids) if (mark.tag in LEVEL) score.dynamics.push({ at, mark: mark.tag });
          for (const w of kids(type, 'wedge')) {
            const key = w.attrs.number || '1';
            if (w.attrs.type === 'crescendo' || w.attrs.type === 'diminuendo') wedges[key] = { from: at, louder: w.attrs.type === 'crescendo' };
            else if (w.attrs.type === 'stop' && wedges[key]) {
              if (at > wedges[key].from) score.hairpins.push({ from: wedges[key].from, to: at, louder: wedges[key].louder });
              delete wedges[key];
            }
          }
        }
      };

      const readNote = (e, at, beats, barNumber) => {
        const pitch = kid(e, 'pitch');
        const midi = pitch ? Math.round(STEP[textOf(pitch, 'step')] + numberOf(pitch, 'alter') + 12 * (numberOf(pitch, 'octave') + 1) + transpose) : NaN;
        if (!Number.isFinite(midi)) return;
        const hand = p === 1 || numberOf(e, 'staff', 1) === 2 ? 'left' : 'right';
        const marks = kids(e, 'notations');
        const inside = (group, tag) => marks.some((n) => kids(n, group).some((g) => has(g, tag)));
        // Both staves may use the same slur numbers, so keep them apart by hand.
        const slurMarks = marks.flatMap((n) => kids(n, 'slur')).map((s) => ({ type: s.attrs.type, key: `${hand}${s.attrs.number || 1}` }));
        const stops = slurMarks.filter((s) => s.type === 'stop').map((s) => s.key);
        const starts = slurMarks.filter((s) => s.type === 'start').map((s) => s.key);
        for (const key of starts) if (!stops.includes(key)) slurs[key] = groups++;
        const open = Object.keys(slurs).find((k) => k.startsWith(hand));
        const tieKey = `${hand}${midi}`;
        const tieTypes = kids(e, 'tie').map((t) => t.attrs.type);
        const held = ties[tieKey];
        if (tieTypes.includes('stop') && held && near(held.at + held.beats, at)) {
          held.beats += beats;
          if (!tieTypes.includes('start')) delete ties[tieKey];
        } else {
          const finger = marks.flatMap((n) => kids(n, 'technical')).map((t) => parseInt(textOf(t, 'fingering'), 10)).find((f) => f >= 1 && f <= 5) || null;
          const note = {
            hand, midi, name: NAMES[midi % 12] + (Math.floor(midi / 12) - 1), at, beats, bar: barNumber, finger,
            staccato: inside('articulations', 'staccato') || inside('articulations', 'staccatissimo'),
            accent: inside('articulations', 'accent') || inside('articulations', 'strong-accent'),
            slur: open === undefined ? null : slurs[open], slurEnd: false,
          };
          score.notes.push(note);
          if (tieTypes.includes('start')) ties[tieKey] = note;
        }
        for (const key of stops) {
          delete slurs[key];
          // One slur can end where the next begins.
          if (starts.includes(key)) slurs[key] = groups++;
        }
      };

      kids(part, 'measure').forEach((measure, m) => {
        let now = start;
        let last = start;
        let furthest = start;
        for (const e of measure.kids) {
          if (e.tag === 'attributes') readAttributes(e);
          else if (e.tag === 'backup') now = Math.max(start, now - numberOf(e, 'duration') / divisions);
          else if (e.tag === 'forward') { now += numberOf(e, 'duration') / divisions; furthest = Math.max(furthest, now); }
          else if (e.tag === 'barline' && has(e, 'repeat')) warnings.add('Repeats are ignored. Play the piece straight through once.');
          else if (e.tag === 'direction' || e.tag === 'sound') readDirection(e, now);
          else if (e.tag === 'note') {
            if (has(e, 'grace') || has(e, 'cue')) { warnings.add('Tiny grace notes are skipped.'); continue; }
            const beats = numberOf(e, 'duration') / divisions;
            const chord = has(e, 'chord');
            readNote(e, chord ? last : now, beats, m + 1);
            if (!chord) { last = now; now += beats; furthest = Math.max(furthest, now); }
          }
        }
        const full = (bar.beats * 4) / bar.unit;
        const written = furthest - start;
        // A pickup bar is shorter than the time signature says.
        const pickup = written > 0 && (measure.attrs.implicit === 'yes' || m === 0);
        const beats = p && score.bars[m] ? score.bars[m].beats : pickup ? written : Math.max(full, written);
        if (!p) score.bars.push({ number: m + 1, at: start, beats });
        start += beats;
      });
      if (!p) score.totalBeats = start;
    });
    if (!score.notes.length) throw new Error('This file has no notes in it.');
    score.tempo = score.tempo || 90;
    score.meter = score.meter || { beats: 4, unit: 4 };
    score.notes.sort((a, b) => a.at - b.at || a.midi - b.midi);
    // Two voices can share one key. It's a single press.
    score.notes = score.notes.filter((n, i, all) => !(i && all[i - 1].midi === n.midi && near(all[i - 1].at, n.at)));
    score.notes.forEach((n, i) => { n.id = i; });
    const ends = {};
    for (const n of score.notes) if (n.slur !== null) ends[n.slur] = Math.max(ends[n.slur] ?? -1, n.at);
    for (const n of score.notes) n.slurEnd = n.slur !== null && near(ends[n.slur], n.at);
    score.dynamics.sort((a, b) => a.at - b.at);
    score.hairpins.sort((a, b) => a.from - b.from);
    score.warnings = [...warnings];
    return score;
  }

  // ---- Sections and loudness ----
  function section(score, { fromBar = 1, toBar = score.bars.length, hands = 'both' } = {}) {
    const first = Math.max(1, Math.min(fromBar, toBar));
    const final = Math.min(score.bars.length, Math.max(fromBar, toBar));
    const bars = score.bars.slice(first - 1, final);
    const from = bars[0].at;
    const to = bars[bars.length - 1].at + bars[bars.length - 1].beats;
    const before = score.dynamics.filter((d) => d.at <= from).pop();
    return {
      ...score, bars, from, to, fromBar: first, toBar: final, hands, whole: score,
      notes: score.notes.filter((n) => n.at >= from - 1e-6 && n.at < to - 1e-6 && (hands === 'both' || n.hand === hands)),
      dynamics: [...(before ? [{ at: from, mark: before.mark }] : []), ...score.dynamics.filter((d) => d.at > from && d.at < to)],
      hairpins: score.hairpins.filter((h) => h.from < to && h.to > from),
    };
  }

  // From 0 (pp) to 1 (ff), gliding through hairpins, or null before any marking.
  function levelAt(part, at) {
    const score = part.whole || part;
    const mark = score.dynamics.filter((d) => d.at <= at + 1e-6).pop();
    if (!mark) return null;
    const level = LEVEL[mark.mark];
    const pin = score.hairpins.filter((h) => h.from <= at + 1e-6 && h.from >= mark.at - 1e-6).pop();
    if (!pin) return level;
    // Glide to the marking at the end of the hairpin, or by a step if there is none.
    const next = score.dynamics.find((d) => d.at >= pin.to - 1e-6 && d.at - pin.to < 1.01);
    const step = pin.louder ? 0.3 : -0.3;
    const target = next && (LEVEL[next.mark] - level) * step > 0 ? LEVEL[next.mark] : Math.max(0, Math.min(1, level + step));
    return level + (target - level) * Math.min(1, (at - pin.from) / (pin.to - pin.from));
  }

  const api = { parse, section, levelAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoScore = api;
})(typeof self !== 'undefined' ? self : this);
