// Knows the tune: finds its notes among everything the microphone heard, makes up
// markings for it, and checks how closely a performance followed those markings.
(function (root) {
  'use strict';
  const { soundOf, median, slope } = root.PianoAnalysis || require('./analysis.js');

  // Frère Jacques, first four bars. Traditional, so free to use.
  const TUNE = [
    [60, 1, 1], [62, 1, 1], [64, 1, 1], [60, 1, 1],
    [60, 1, 2], [62, 1, 2], [64, 1, 2], [60, 1, 2],
    [64, 1, 3], [65, 1, 3], [67, 2, 3],
    [64, 1, 4], [65, 1, 4], [67, 2, 4],
  ].map(([midi, beats, bar], i, all) => ({
    midi, beats, bar, at: all.slice(0, i).reduce((sum, n) => sum + n[1], 0),
  }));

  // ---- Matching what was heard to the tune ----
  const MISSING = 0.8;      // cost of a tune note nobody heard
  const EXTRA = 0.03;       // cost of a sound that isn't in the tune
  const MIN_FOUND = 10;     // fewer than this and it probably isn't the tune

  function pitchCost(want, heard) {
    if (heard === null) return 0.5;
    const d = Math.abs(want - heard);
    if (d === 0) return 0;
    // Neighbours, octaves and the like are usually the page mishearing.
    return d === 1 || [12, 19, 24, 28].includes(d) ? 0.3 : 0.8;
  }

  // Tries many speeds. At each one, finds the cheapest way through the heard
  // notes in order, allowing extra sounds and missed notes.
  function match(result) {
    const heard = result.notes;
    const n = TUNE.length;
    let best = { cost: Infinity };
    for (let beat = 0.25; beat < 1.7; beat *= 1.04) {
      const cost = [];
      const from = [];
      for (let i = 0; i < n; i++) {
        cost.push(new Float64Array(heard.length));
        from.push(new Array(heard.length));
        for (let j = 0; j < heard.length; j++) {
          let c = i * MISSING;
          let back = null;
          for (let pi = Math.max(0, i - 3); pi < i; pi++) {
            const gap = (TUNE[i].at - TUNE[pi].at) * beat;
            for (let pj = j - 1; pj >= 0; pj--) {
              const dt = heard[j].start - heard[pj].start;
              if (dt > gap * 1.8) break;
              const total = cost[pi][pj] + (i - pi - 1) * MISSING + (j - pj - 1) * EXTRA +
                2 * Math.min(1, Math.abs(dt / gap - 1));
              if (total < c) { c = total; back = [pi, pj]; }
            }
          }
          cost[i][j] = c + pitchCost(TUNE[i].midi, heard[j].midi);
          from[i][j] = back;
          const all = cost[i][j] + (n - 1 - i) * MISSING;
          if (all < best.cost) best = { cost: all, i, j, from, beat };
        }
      }
    }
    if (!best.from) return null;
    const picked = new Array(n).fill(null);
    for (let at = [best.i, best.j]; at; at = best.from[at[0]][at[1]]) picked[at[0]] = heard[at[1]];
    const found = picked.filter(Boolean).length;
    const right = picked.filter((h, i) => h && pitchCost(TUNE[i].midi, h.midi) < 0.8).length;
    if (found < MIN_FOUND || right < MIN_FOUND) return null;

    // Measure each note again, up to the next tune note, ignoring extra sounds.
    const { step, db } = result.curve;
    const notes = picked.map((h, i) => {
      if (!h) return null;
      const next = picked.slice(i + 1).findIndex(Boolean);
      const planned = h.start + TUNE[i].beats * best.beat;
      const until = next === 0 ? picked[i + 1].start : Math.min(planned, result.seconds);
      const f = Math.round(h.start / step);
      const end = Math.max(f + 1, Math.min(db.length, Math.round(until / step)));
      const { loudness, stop } = soundOf(db, result.noiseDb, f, end);
      return {
        index: i, start: h.start, end: stop * step, loudness, midi: TUNE[i].midi,
        length: Math.min(1, (stop - f) / (end - f)),
        wrong: pitchCost(TUNE[i].midi, h.midi) >= 0.8,
        overNoise: loudness - result.noiseDb,
      };
    });
    const kept = notes.filter(Boolean);
    const louds = kept.map((k) => k.loudness);
    return {
      notes, found, beat: best.beat, extra: heard.length - found,
      summary: {
        length: median(kept.map((k) => k.length)),
        loudness: median(louds),
        growth: slope(kept.map((k) => k.index), louds) * (n - 1),
      },
    };
  }

  // ---- Markings ----
  // Each note gets { loud: 'pp' | 'mf' | 'ff', touch: 'staccato' | 'legato', group }.
  // Notes in the same legato group sit under one slur.
  function makeMarks(changing, random = Math.random) {
    const groups = [];
    for (const bar of [1, 2, 3, 4]) {
      const inBar = TUNE.map((t, i) => i).filter((i) => TUNE[i].bar === bar);
      if (changing === 'notes') groups.push(inBar.slice(0, 2), inBar.slice(2));
      else groups.push(inBar);
    }
    const pick = (list) => list[Math.floor(random() * list.length)];
    const marks = new Array(TUNE.length);
    for (let attempt = 0; attempt < 200; attempt++) {
      let last = null;
      groups.forEach((group, g) => {
        // A slur needs at least two notes.
        const touch = group.length < 2 ? 'staccato' : pick(['staccato', 'legato']);
        // Loudness changes at most once a bar, so there is time to react.
        const newBar = g === 0 || TUNE[group[0]].bar !== TUNE[groups[g - 1][0]].bar;
        if (newBar) last = pick(['pp', 'pp', 'mf', 'ff', 'ff']);
        group.forEach((i) => { marks[i] = { loud: last, touch, group: g }; });
      });
      const has = (key, value) => marks.some((m) => m[key] === value);
      if (has('loud', 'pp') && has('loud', 'ff') && has('touch', 'staccato') && has('touch', 'legato')) break;
    }
    return marks;
  }

  // ---- Loudness check ----
  // A room and a phone make some pitches louder than others, so each pitch gets
  // its own quiet and loud level from the player's all-quiet and all-loud takes.
  function loudnessRange(quiet, loud) {
    const levels = (matched, midi) => matched.notes.filter((k) => k && !k.wrong && (midi === null || k.midi === midi)).map((k) => k.loudness);
    const range = {};
    for (const midi of new Set(TUNE.map((t) => t.midi))) {
      const q = levels(quiet, midi);
      const l = levels(loud, midi);
      range[midi] = q.length && l.length
        ? { quiet: median(q), loud: median(l) }
        : { quiet: median(levels(quiet, null)), loud: median(levels(loud, null)) };
    }
    return range;
  }

  // ---- Judging ----
  // Starting guesses, to be tuned with real recordings.
  const MIN_RANGE_DB = 5;       // quiet and loud closer than this can't be told apart
  const MIN_OVER_NOISE = 15;    // quieter than this, the end of a note is lost in the room
  const STACCATO_MOST = 0.6;
  const LEGATO_LEAST = 0.75;
  // Where the note falls between the player's quiet (0) and loud (1).
  const LOUD_LIMITS = { pp: [-Infinity, 0.35], mf: [0.15, 0.85], ff: [0.65, Infinity] };

  function judgeLoud(note, mark, range) {
    if (!range) return { result: 'unsure', why: 'no loudness check' };
    const { quiet, loud } = range[note.midi];
    if (loud - quiet < MIN_RANGE_DB) return { result: 'unsure', why: 'quiet and loud were too alike' };
    const place = (note.loudness - quiet) / (loud - quiet);
    const [least, most] = LOUD_LIMITS[mark.loud];
    return { place, result: place < least ? 'too quiet' : place > most ? 'too loud' : 'ok' };
  }

  function judgeTouch(note, mark, nextMark) {
    // The last note under a slur doesn't have to join the next one.
    if (mark.touch === 'legato' && !(nextMark && nextMark.group === mark.group)) return { result: 'skip' };
    if (note.overNoise < MIN_OVER_NOISE) return { result: 'unsure', why: 'too close to the room noise' };
    if (mark.touch === 'staccato') return { result: note.length <= STACCATO_MOST ? 'ok' : 'too long' };
    return { result: note.length >= LEGATO_LEAST ? 'ok' : 'too short' };
  }

  function judge(matched, marks, range) {
    const notes = marks.map((mark, i) => {
      const note = matched.notes[i];
      if (!note) return { missed: true, loud: { result: 'skip' }, touch: { result: 'skip' } };
      if (note.wrong) return { wrong: true, loud: { result: 'skip' }, touch: { result: 'skip' } };
      return { loud: judgeLoud(note, mark, range), touch: judgeTouch(note, mark, marks[i + 1]) };
    });
    const count = (key) => {
      const judged = notes.map((n) => n[key].result).filter((r) => r !== 'skip');
      return {
        ok: judged.filter((r) => r === 'ok').length,
        judged: judged.filter((r) => r !== 'unsure').length,
        unsure: judged.filter((r) => r === 'unsure').length,
      };
    };
    return { notes, right: notes.filter((n) => !n.missed && !n.wrong).length, loud: count('loud'), touch: count('touch') };
  }

  const api = { TUNE, match, makeMarks, loudnessRange, judge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoTune = api;
})(typeof self !== 'undefined' ? self : this);
