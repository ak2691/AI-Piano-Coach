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
  const SAME_NOTE = 0.22;   // sounds this close together are parts of one note
  const LOUDER_DB = 3;      // unless the later one is this much louder
  const TAIL = 0.6;         // cost of picking the fading end of a louder sound
  const TAIL_DB = 8;
  const FADE_DB = 5;        // a drop smaller than this in 80 ms is a fade, not a key let go

  function pitchCost(want, heard) {
    if (heard === null) return 0.4;
    const d = Math.abs(want - heard);
    // Far below the tune is the thump of the keyboard, not a wrong key.
    if (want - heard > 14 && ![19, 24, 28].includes(d)) return 0.4;
    if (d === 0) return 0;
    // Neighbours, octaves and the like are usually the page mishearing.
    return d === 1 || [12, 19, 24, 28].includes(d) ? 0.3 : 0.8;
  }

  // One key press can be heard as two or three sounds: the knock, the note, its
  // echo. Joins them, keeping the first start and every pitch that was heard.
  function joinParts(notes) {
    const out = [];
    for (const n of notes) {
      const last = out[out.length - 1];
      if (last && n.start - last.start < SAME_NOTE && n.loudness < last.loudness + LOUDER_DB) last.pitches.push(n.midi);
      else out.push({ start: n.start, loudness: n.loudness, pitches: [n.midi] });
    }
    return out;
  }
  const bestPitch = (want, h) => Math.min(...h.pitches.map((p) => pitchCost(want, p)));

  // Tries many speeds. At each one, finds the cheapest way through the heard
  // notes in order, allowing extra sounds and missed notes.
  function match(result) {
    const heard = joinParts(result.notes);
    const n = TUNE.length;
    let best = { cost: Infinity };
    for (let beat = 0.25; beat < 1.7; beat *= 1.04) {
      const cost = [];
      const from = [];
      for (let i = 0; i < n; i++) {
        cost.push(new Float64Array(heard.length));
        from.push(new Array(heard.length));
        for (let j = 0; j < heard.length; j++) {
          const before = heard[j - 1];
          const tail = before && heard[j].start - before.start < 0.7 * beat &&
            heard[j].loudness < before.loudness - TAIL_DB ? TAIL : 0;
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
          cost[i][j] = c + tail + bestPitch(TUNE[i].midi, heard[j]);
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
    const right = picked.filter((h, i) => h && bestPitch(TUNE[i].midi, h) < 0.8).length;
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
        // Letting go of a key cuts the sound off. A held note dies away slowly.
        faded: stop < end && db[Math.max(f, stop - 8)] - db[stop] < FADE_DB,
        wrong: bestPitch(TUNE[i].midi, h) >= 0.8,
        overNoise: loudness - result.noiseDb,
      };
    });
    const kept = notes.filter(Boolean);
    const louds = kept.map((k) => k.loudness);
    return {
      notes, found, beat: best.beat, extra: result.notes.length - found,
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

  // Why a take can't be used as a loudness check, or null if it can. It has to be
  // the whole tune at one level: the same key shouldn't jump around in loudness.
  const MOST_JUMP_DB = 6;
  function checkProblem(matched) {
    if (matched.found < TUNE.length - 1) return 'some notes were not heard';
    const jumps = [];
    for (const midi of new Set(TUNE.map((t) => t.midi))) {
      const levels = matched.notes.filter((k) => k && k.midi === midi).map((k) => k.loudness);
      if (levels.length > 1) jumps.push(Math.max(...levels) - Math.min(...levels));
    }
    return median(jumps) > MOST_JUMP_DB ? 'it had both quiet and loud parts' : null;
  }

  // ---- Judging ----
  // Starting guesses, to be tuned with real recordings.
  const MIN_RANGE_DB = 5;       // quiet and loud closer than this can't be told apart
  const MIN_OVER_NOISE = 15;    // quieter than this, the end of a note is lost in the room
  const STACCATO_MOST = 0.6;
  const LEGATO_LEAST = 0.75;
  // Where the note falls between the player's quiet (0) and loud (1). Notes can
  // be this far from the target, and at least SLACK_DB, because nobody plays
  // every note of a bar equally loud.
  const TARGET = { pp: 0, mf: 0.5, ff: 1 };
  const SLACK = 0.35;
  const SLACK_DB = 4;
  const MOST_SLACK = 0.4;       // any more and playing it all the same would nearly pass
  const canCompare = ({ quiet, loud }) => loud - quiet >= MIN_RANGE_DB;

  // How much louder this whole take is than the loudness check, because the phone
  // moved or the volume changed. pp and ff only mean something next to each other,
  // so this is taken out before judging.
  function takeShift(matched, marks, range) {
    const off = [];
    matched.notes.forEach((note, i) => {
      if (!note || note.wrong || !canCompare(range[note.midi])) return;
      const { quiet, loud } = range[note.midi];
      off.push(note.loudness - (quiet + TARGET[marks[i].loud] * (loud - quiet)));
    });
    // The middle note's own value. Averaging the middle two could land between two
    // groups of notes and excuse both.
    off.sort((a, b) => a - b);
    return off.length ? off[(off.length - 1) >> 1] : 0;
  }

  function judgeLoud(note, mark, range, shift) {
    if (!range) return { result: 'unsure', why: 'no loudness check' };
    if (!canCompare(range[note.midi])) return { result: 'unsure', why: 'quiet and loud were too alike' };
    const { quiet, loud } = range[note.midi];
    const place = (note.loudness - shift - quiet) / (loud - quiet);
    const slack = Math.min(MOST_SLACK, Math.max(SLACK, SLACK_DB / (loud - quiet)));
    const off = place - TARGET[mark.loud];
    const result = off > slack && mark.loud !== 'ff' ? 'too loud' : off < -slack && mark.loud !== 'pp' ? 'too quiet' : 'ok';
    return { place, result };
  }

  function judgeTouch(note, mark, nextMark) {
    // The last note under a slur doesn't have to join the next one.
    if (mark.touch === 'legato' && !(nextMark && nextMark.group === mark.group)) return { result: 'skip' };
    if (note.overNoise < MIN_OVER_NOISE) return { result: 'unsure', why: 'too close to the room noise' };
    if (mark.touch === 'staccato') return { result: note.length <= STACCATO_MOST ? 'ok' : 'too long' };
    if (note.length >= LEGATO_LEAST) return { result: 'ok' };
    return note.faded ? { result: 'unsure', why: 'the note died away by itself' } : { result: 'too short' };
  }

  function judge(matched, marks, range) {
    const shift = range ? takeShift(matched, marks, range) : 0;
    const notes = marks.map((mark, i) => {
      const note = matched.notes[i];
      if (!note) return { missed: true, loud: { result: 'skip' }, touch: { result: 'skip' } };
      if (note.wrong) return { wrong: true, loud: { result: 'skip' }, touch: { result: 'skip' } };
      return { loud: judgeLoud(note, mark, range, shift), touch: judgeTouch(note, mark, marks[i + 1]) };
    });
    const count = (key) => {
      const judged = notes.map((n) => n[key].result).filter((r) => r !== 'skip');
      return {
        ok: judged.filter((r) => r === 'ok').length,
        judged: judged.filter((r) => r !== 'unsure').length,
        unsure: judged.filter((r) => r === 'unsure').length,
      };
    };
    return { notes, shift, right: notes.filter((n) => !n.missed && !n.wrong).length, loud: count('loud'), touch: count('touch') };
  }

  // ---- Feedback ----
  // One plain comment per bar. Single notes vary too much to be worth a remark, so
  // each bar is judged by its middle note, and near misses are worded gently.
  const CLOSE = 0.7;            // further than this from the target is a clear miss
  const APART = 0.25;           // gap between two levels that counts as a difference
  const LOUD_WORDS = {
    pp: { good: 'nice and quiet', high: ['a little loud for very quiet', 'louder than marked, try much softer'] },
    mf: {
      good: 'a good medium',
      high: ['close to your loud playing', 'louder than marked, try a bit softer'],
      low: ['close to your quiet playing', 'quieter than marked, try a bit louder'],
    },
    ff: { good: 'nice and loud', low: ['could be a little louder', 'quieter than marked, try much louder'] },
  };
  const TOUCH_WORDS = {
    staccato: {
      good: 'short notes were clearly short', close: 'some short notes rang on',
      off: 'short notes were held too long', unsure: 'couldn\'t tell how short the notes were',
    },
    legato: {
      good: 'nice and smooth', close: 'mostly smooth, with a gap or two',
      off: 'there were gaps between the smooth notes', unsure: 'couldn\'t tell how smooth the notes were',
    },
  };

  function loudComment(places, mark) {
    if (places.length < 2) return { result: 'unsure', text: 'couldn\'t tell how loud it was' };
    const off = median(places) - TARGET[mark];
    const words = LOUD_WORDS[mark][off > 0 ? 'high' : 'low'];
    if (!words || Math.abs(off) <= MOST_SLACK) return { result: 'good', text: LOUD_WORDS[mark].good };
    return Math.abs(off) <= CLOSE ? { result: 'close', text: words[0] } : { result: 'off', text: words[1] };
  }

  function touchComment(results, touch) {
    const known = results.filter((r) => r !== 'skip' && r !== 'unsure');
    const share = known.filter((r) => r === 'ok').length / known.length;
    // One note is too little to call a clear miss.
    const result = !known.length ? 'unsure' : share >= 0.6 ? 'good' : share >= 0.3 || known.length < 2 ? 'close' : 'off';
    return { result, text: TOUCH_WORDS[touch][result] };
  }

  function feedback(judged, marks) {
    const bars = [1, 2, 3, 4].map((bar) => {
      const inBar = TUNE.map((t, i) => i).filter((i) => TUNE[i].bar === bar);
      const places = inBar.map((i) => judged.notes[i].loud.place).filter((p) => p !== undefined);
      const touches = [...new Set(inBar.map((i) => marks[i].touch))].map((touch) =>
        touchComment(inBar.filter((i) => marks[i].touch === touch).map((i) => judged.notes[i].touch.result), touch));
      return {
        bar,
        loud: loudComment(places, marks[inBar[0]].loud),    // loudness never changes inside a bar
        touch: {
          result: ['off', 'close', 'good', 'unsure'].find((r) => touches.some((t) => t.result === r)),
          text: touches.map((t) => t.text).join(', '),
        },
      };
    });

    // The main question: did the quiet, medium and loud parts sound different?
    const levels = ['pp', 'mf', 'ff'].map((loud) => ({
      loud, places: judged.notes.filter((n, i) => marks[i].loud === loud && n.loud.place !== undefined).map((n) => n.loud.place),
    })).filter((l) => l.places.length >= 2).map((l) => ({ loud: l.loud, place: median(l.places) }));
    const pairs = (test) => levels.slice(1).map((l, k) => [levels[k], l])
      .filter(([a, b]) => test(b.place - a.place)).map(([a, b]) => [a.loud, b.loud]);
    const alike = pairs((gap) => Math.abs(gap) < APART);
    const swapped = pairs((gap) => gap <= -APART);     // the softer marking was played louder
    return { bars, contrast: levels.length < 2 ? null : { levels: levels.map((l) => l.loud), alike, swapped } };
  }

  const api = { TUNE, match, makeMarks, loudnessRange, checkProblem, judge, feedback };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoTune = api;
})(typeof self !== 'undefined' ? self : this);
