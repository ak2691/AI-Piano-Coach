// Matches what was played to the sheet music, measures each skill and picks one tip.
// Plain math. The limits are starting guesses, to be tuned with real recordings.
(function (root) {
  'use strict';
  const { levelAt } = root.PianoScore || require('./score.js');
  const { TIPS, LINES, REFUSED } = root.PianoTips || require('./tips.js');

  const median = (list) => {
    if (!list.length) return NaN;
    const s = [...list].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const uniq = (list) => [...new Set(list)].sort((a, b) => a - b);

  const KEY_NAMES = ['C', 'C sharp', 'D', 'E flat', 'E', 'F', 'F sharp', 'G', 'A flat', 'A', 'B flat', 'B'];

  // ---- Matching ----
  const CHORD = 0.09;          // starts this close together are one chord
  const MISSED = 0.7;          // cost of a written note nobody heard
  const WRONG = 0.75;          // cost of a different key in its place
  const EXTRA = 0.25;          // cost of a sound that isn't in the music
  const FOUND = 0.6;           // credit for each right note, so gaps don't end the match early
  const UNPLAYED = 0.25;       // cost of a written chord before the start or after the end
  const LEAP = 1.3;            // most that bad timing can cost, so a pause doesn't break the match

  const BACK = 30;             // how many sounds to look back over, for a bar or two played again

  // Written notes that start together.
  function writtenChords(section) {
    const out = [];
    for (const n of section.notes) {
      const last = out[out.length - 1];
      if (last && Math.abs(last.at - n.at) < 1e-6) last.notes.push(n);
      else out.push({ at: n.at, notes: [n] });
    }
    return out;
  }
  function playedChords(notes) {
    const out = [];
    notes.forEach((n, index) => {
      const last = out[out.length - 1];
      // The same key twice is two presses, however fast.
      if (last && n.start - last.start < CHORD && !last.notes.some((o) => o.midi === n.midi)) last.notes.push({ ...n, index });
      else out.push({ start: n.start, notes: [{ ...n, index }] });
    });
    for (const c of out) c.time = median(c.notes.map((n) => n.start));
    return out;
  }

  // Which played note is which written note, inside one chord.
  function pair(written, played) {
    const left = [...played];
    const pairs = [];
    const waiting = [];
    for (const w of written) {
      const i = left.findIndex((p) => p.midi === w.midi);
      if (i >= 0) pairs.push({ w, p: left.splice(i, 1)[0], right: true });
      else waiting.push(w);
    }
    let missed = 0;
    for (const w of waiting) {
      let best = -1;
      left.forEach((p, i) => { if (Math.abs(p.midi - w.midi) <= 4 && (best < 0 || Math.abs(p.midi - w.midi) < Math.abs(left[best].midi - w.midi))) best = i; });
      if (best >= 0) pairs.push({ w, p: left.splice(best, 1)[0], right: false });
      else { pairs.push({ w, p: null, right: false }); missed++; }
    }
    const rights = pairs.filter((x) => x.right).length;
    const wrongs = pairs.length - rights - missed;
    return { pairs, left, rights, cost: missed * MISSED + wrongs * WRONG + left.length * EXTRA };
  }

  // Finds the cheapest way through both lists, trying many speeds.
  function match(written, played) {
    const I = written.length;
    const J = played.length;
    const fit = written.map((w) => played.map((p) => pair(w.notes, p.notes)));
    const skipWritten = [0];
    written.forEach((w) => skipWritten.push(skipWritten[skipWritten.length - 1] + w.notes.length * MISSED));
    const skipPlayed = [0];
    played.forEach((p) => skipPlayed.push(skipPlayed[skipPlayed.length - 1] + Math.min(2, p.notes.length) * EXTRA));
    // Logs are slow, so they are worked out once for all speeds.
    const logGap = written.map((w, i) => Float64Array.from({ length: 4 }, (_, k) => (i > k ? Math.log(w.at - written[i - 1 - k].at) : 0)));
    const logTime = played.map((p, j) => Float64Array.from({ length: Math.min(j, BACK) }, (_, k) => Math.log(Math.max(1e-3, p.time - played[j - 1 - k].time))));
    let best = { cost: Infinity };
    const tryBeat = (beat) => {
      const cost = new Float64Array(I * J);
      const from = new Int32Array(I * J).fill(-1);
      const logBeat = Math.log(beat);
      for (let i = 0; i < I; i++) {
        for (let j = 0; j < J; j++) {
          let c = i * UNPLAYED + skipPlayed[j] * 0.5;
          let back = -1;
          for (let k = 0; k < 4 && k < i; k++) {
            const pi = i - 1 - k;
            const gap = logGap[i][k] + logBeat;
            const missed = skipWritten[i] - skipWritten[pi + 1];
            for (let m = 0; m < logTime[j].length; m++) {
              const pj = j - 1 - m;
              const steps = missed + skipPlayed[j] - skipPlayed[pj + 1];
              const total = cost[pi * J + pj] + steps + Math.min(LEAP, 1.6 * Math.abs(logTime[j][m] - gap));
              if (total < c) { c = total; back = pi * J + pj; }
            }
          }
          const here = i * J + j;
          cost[here] = c + fit[i][j].cost - FOUND * fit[i][j].rights;
          from[here] = back;
          const all = cost[here] + (I - 1 - i) * UNPLAYED + (skipPlayed[J] - skipPlayed[j + 1]);
          if (fit[i][j].rights && all < best.cost) best = { cost: all, here, from, beat };
        }
      }
    };
    for (let beat = 0.22; beat < 2.4; beat *= 1.2) tryBeat(beat);
    if (best.from) for (const near of [0.87, 0.93, 1.07, 1.14].map((x) => x * best.beat)) tryBeat(near);
    if (!best.from) return null;
    const path = [];
    for (let at = best.here; at >= 0; at = best.from[at]) {
      const i = Math.floor(at / J);
      path.unshift({ i, j: at % J, fit: fit[i][at % J] });
    }
    return { path, beat: best.beat };
  }

  // ---- Rhythm ----
  // Each gap is compared with the player's own speed around it, so slow practice is fine.
  function judgeRhythm(path, written, played, beat, mic) {
    const steps = path.slice(1).map((s, k) => {
      const beats = written[s.i].at - written[path[k].i].at;
      return { k: k + 1, beats, dt: played[s.j].time - played[path[k].j].time };
    });
    const rate = steps.map((s) => s.dt / s.beats);
    const local = steps.map((s, k) => {
      const near = rate.slice(Math.max(0, k - 5), k + 6).filter((_, m) => m + Math.max(0, k - 5) !== k);
      return near.length >= 2 ? median(near) : beat;
    });
    const timing = path.map(() => ({ result: 'ok', off: 0 }));
    const pauses = [];
    let carried = 0;           // a note that came early makes the next gap long, which isn't a second fault
    steps.forEach((s, k) => {
      const error = s.dt - s.beats * local[k];
      const off = error + carried;
      const limit = Math.max(mic ? 0.075 : 0.055, 0.17 * local[k]);
      if (error > 1.2 * local[k] && error > 0.6) { pauses.push(s.k); timing[s.k] = { result: 'late', off: error / local[k] }; carried = 0; return; }
      timing[s.k] = { result: Math.abs(off) <= limit ? 'ok' : off > 0 ? 'late' : 'early', off: off / local[k] };
      // Fades, so a player who settles at a new speed isn't marked late for ever.
      carried = Math.abs(off) <= limit ? off * 0.3 : off * 0.9;
    });
    const third = Math.floor(rate.length / 3);
    const change = third >= 4 ? median(rate.slice(-third)) / median(rate.slice(0, third)) : 1;
    return { timing, pauses, beat: median(rate.length ? rate : [beat]), change, count: steps.length };
  }

  // ---- Skills ----
  const skill = (name, result, detail = [], bars = [], cause = name) =>
    ({ result, text: LINES[name][result], detail, bars: uniq(bars), cause });
  const share = (good, all) => (all ? good / all : 1);
  const grade = (s, good, close) => (s >= good ? 'good' : s >= close ? 'close' : 'off');
  const RANK = { off: 0, close: 1, good: 2, unsure: 3, none: 4 };
  const barList = (bars) => {
    const list = uniq(bars);
    return list.length === 1 ? `bar ${list[0]}` : `bars ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  };

  function judgeTouch(section, results, heard, beat, mic) {
    const known = { staccato: [], legato: [] };
    const gaps = [];
    for (const hand of ['right', 'left']) {
      const line = section.notes.filter((n) => n.hand === hand);
      for (const n of line) {
        const r = results.get(n.id);
        if (r.status !== 'right') continue;
        const next = line.find((o) => o.at > n.at + 1e-6);
        const nextOnes = next ? line.filter((o) => Math.abs(o.at - next.at) < 1e-6) : [];
        const nextPlayed = nextOnes.map((o) => results.get(o.id)).filter((o) => o.played !== null).map((o) => heard[o.played].start);
        const p = heard[r.played];
        const joined = next && next.at - n.at <= n.beats + 1e-6;
        const until = joined && nextPlayed.length ? Math.min(...nextPlayed) : null;
        const room = until !== null ? Math.min(until - p.start, 1.6 * n.beats * beat) : n.beats * beat;
        const held = (p.end - p.start) / room;
        if (n.staccato) {
          // A long ring may be the room, so only a clear release counts against the player.
          r.touch = held <= (mic ? 0.68 : 0.62) ? 'ok' : p.endSure === false ? 'unsure' : 'too long';
          known.staccato.push({ n, r });
        } else if (n.slur !== null && !n.slurEnd && until !== null) {
          if (nextOnes.some((o) => o.midi === n.midi)) continue;       // a repeated key has to come up
          r.touch = held >= (mic ? 0.72 : 0.8) ? 'ok' : p.endSure === false ? 'unsure' : 'too short';
          known.legato.push({ n, r });
        } else if (n.slur === null && until !== null && held < 0.4 && p.endSure !== false) gaps.push(n.bar);
      }
    }
    const parts = Object.entries(known).filter(([, list]) => list.length).map(([kind, list]) => {
      const sure = list.filter((x) => x.r.touch !== 'unsure');
      const bad = sure.filter((x) => x.r.touch !== 'ok');
      const result = sure.length < 2 ? 'unsure' : grade(share(sure.length - bad.length, sure.length), 0.75, 0.45);
      const perBar = uniq(bad.map((x) => x.n.bar)).filter((b) => {
        const here = sure.filter((x) => x.n.bar === b);
        return here.filter((x) => x.r.touch !== 'ok').length * 2 >= here.length;
      });
      const what = kind === 'staccato' ? 'Dotted notes' : 'Notes under curved lines';
      const good = kind === 'staccato' ? 'were nice and short' : 'were joined smoothly';
      const poor = kind === 'staccato' ? 'rang on' : 'had gaps between them';
      const where = perBar.length ? ` in ${barList(perBar)}` : '';
      return { kind, result, bars: perBar, bad: share(bad.length, sure.length),
        detail: result === 'unsure' ? `${what} were hard to hear clearly.` : result === 'good' ? `${what} ${good}.` : `${result === 'close' ? `Some ${what.toLowerCase()}` : what} ${poor}${where}.` };
    });
    if (!parts.length) return skill('articulation', 'none');
    parts.sort((a, b) => RANK[a.result] - RANK[b.result] || b.bad - a.bad);
    const detail = parts.map((p) => p.detail);
    if (uniq(gaps).length) detail.push(`There were small gaps between plain notes in ${barList(gaps)}. Hold them a little longer.`);
    return skill('articulation', parts[0].result, detail, parts[0].result === 'good' ? [] : parts[0].bars, parts[0].kind);
  }

  // Only compares the player with themself: did quiet, medium and loud sound different?
  function judgeDynamics(section, results, heard) {
    const rows = section.notes.filter((n) => results.get(n.id).status === 'right')
      .map((n) => ({ n, level: levelAt(section, n.at), loud: heard[results.get(n.id).played].loudness, pin: section.hairpins.findIndex((h) => n.at >= h.from && n.at < h.to) }));
    const hands = ['right', 'left'].map((hand) => rows.filter((r) => r.n.hand === hand && !r.n.accent)).filter((l) => l.length);
    const problems = [];
    const detail = [];
    let checked = 0;
    let possible = 0;

    const levels = uniq(rows.filter((r) => r.pin < 0 && r.level !== null).map((r) => Math.round(r.level * 10) / 10));
    const barsAt = (level) => uniq(rows.filter((r) => r.pin < 0 && r.level !== null && Math.abs(r.level - level) < 0.06).map((r) => r.n.bar));
    if (levels.length > 1) {
      possible++;
      // Hands are compared separately, because low and high notes carry differently.
      for (let k = 1; k < levels.length; k++) {
        const quiet = levels[k - 1];
        const loud = levels[k];
        const gaps = hands.map((list) => {
          const a = list.filter((r) => r.pin < 0 && r.level !== null && Math.abs(r.level - quiet) < 0.06).map((r) => r.loud);
          const b = list.filter((r) => r.pin < 0 && r.level !== null && Math.abs(r.level - loud) < 0.06).map((r) => r.loud);
          return a.length >= 2 && b.length >= 2 ? { gap: median(b) - median(a), weight: Math.min(a.length, b.length) } : null;
        }).filter(Boolean);
        if (!gaps.length) continue;
        checked++;
        const gap = gaps.reduce((s, g) => s + g.gap * g.weight, 0) / gaps.reduce((s, g) => s + g.weight, 0);
        const wide = loud - quiet >= 0.35;
        const bars = [...barsAt(quiet), ...barsAt(loud)];
        if (gap <= -2.5) { problems.push({ result: 'off', cause: 'swapped', bars }); detail.push('A quiet part came out louder than a loud part.'); }
        else if (gap < (wide ? 2 : 0.8)) { problems.push({ result: wide ? 'off' : 'close', cause: 'contrast', bars }); detail.push('The quiet and loud parts sounded much the same.'); }
        else if (wide && gap < 3.5) { problems.push({ result: 'close', cause: 'contrast', bars }); detail.push('The loud and quiet parts were a little different. You can go further.'); }
        else detail.push('The loud parts clearly sounded louder than the quiet parts.');
      }
    }

    section.hairpins.forEach((h, index) => {
      const written = section.notes.filter((n) => n.at >= h.from && n.at <= h.to);
      if (h.to - h.from < 2 || !written.length) return;
      possible++;
      const rises = hands.map((list) => {
        const inside = list.filter((r) => r.n.at >= h.from && r.n.at <= h.to);
        if (inside.length < 4) return null;
        const mx = mean(inside.map((r) => r.n.at));
        const my = mean(inside.map((r) => r.loud));
        const wide = inside.reduce((s, r) => s + (r.n.at - mx) ** 2, 0);
        return wide ? { rise: (inside.reduce((s, r) => s + (r.n.at - mx) * (r.loud - my), 0) / wide) * (h.to - h.from), weight: inside.length } : null;
      }).filter(Boolean);
      if (!rises.length) return;
      checked++;
      const rise = (h.louder ? 1 : -1) * rises.reduce((s, r) => s + r.rise * r.weight, 0) / rises.reduce((s, r) => s + r.weight, 0);
      const bars = uniq(section.notes.filter((n) => n.at >= h.from && n.at < h.to).map((n) => n.bar));
      const words = h.louder ? 'getting louder' : 'getting quieter';
      if (rise < -3) { problems.push({ result: 'off', cause: 'hairpin', bars, index }); detail.push(`In ${barList(bars)}, ${words} went the other way.`); }
      else if (rise < 1.5) { problems.push({ result: 'close', cause: 'hairpin', bars, index }); detail.push(`In ${barList(bars)}, ${words} was hard to hear.`); }
      else detail.push(`I could hear you ${words} in ${barList(bars)}.`);
    });

    for (const r of rows.filter((x) => x.n.accent)) {
      const around = rows.filter((o) => o.n.hand === r.n.hand && !o.n.accent && Math.abs(o.n.at - r.n.at) <= 2).map((o) => o.loud);
      if (around.length >= 2) detail.push(r.loud - median(around) >= 1.5 ? `The accent in bar ${r.n.bar} stood out.` : `The accent in bar ${r.n.bar} could stand out a little more. That's the small > by one note: play it a bit stronger than its neighbors.`);
    }
    if (!possible) return skill('dynamics', 'none', detail);
    if (!checked) return skill('dynamics', 'unsure', detail);
    problems.sort((a, b) => RANK[a.result] - RANK[b.result]);
    const worst = problems[0];
    return worst ? skill('dynamics', worst.result, detail, worst.bars, worst.cause) : skill('dynamics', 'good', detail);
  }

  function judgeVoicing(section, written, results, heard, mic) {
    if (!section.notes.some((n) => n.hand === 'left') || !section.notes.some((n) => n.hand === 'right')) return skill('voicing', 'none');
    const gaps = [];
    for (const c of written) {
      const loud = (hand) => c.notes.filter((n) => n.hand === hand && results.get(n.id).status === 'right').map((n) => ({ midi: n.midi, bar: n.bar, loud: heard[results.get(n.id).played].loudness }));
      const right = loud('right');
      const left = loud('left');
      if (right.length && left.length) gaps.push({ bar: right[0].bar, gap: right.reduce((a, b) => (b.midi > a.midi ? b : a)).loud - mean(left.map((l) => l.loud)) });
    }
    if (gaps.length < 2) return skill('voicing', 'unsure');
    // A microphone hears low and high notes differently, so it has to be clearer.
    const off = mic ? -4.5 : -2.5;
    const middle = median(gaps.map((g) => g.gap));
    const bars = uniq(gaps.map((g) => g.bar)).filter((b) => median(gaps.filter((g) => g.bar === b).map((g) => g.gap)) < off);
    const result = middle >= (mic ? -1.5 : 0) ? 'good' : middle >= off ? 'close' : 'off';
    const detail = result === 'good' && bars.length ? [`The left hand was a little strong in ${barList(bars)}.`] : [];
    return skill('voicing', result, detail, result === 'good' ? [] : bars);
  }

  const SURE = 0.6;
  function judgeFingers(section, results, fingers) {
    if (!fingers || !fingers.length) return skill('fingering', 'none');
    const byIndex = new Map(fingers.map((f) => [f.index, f]));
    const different = [];
    let seen = 0;
    let asked = 0;
    for (const n of section.notes) {
      const r = results.get(n.id);
      if (r.status !== 'right' || !n.finger) continue;
      asked++;
      const f = byIndex.get(r.played);
      const sure = f && f.finger && f.sure >= SURE && (!f.hand || f.hand === n.hand);
      r.finger = { played: f ? f.finger : null, written: n.finger, result: !sure ? 'unsure' : f.finger === n.finger ? 'ok' : 'different' };
      if (sure) { seen++; if (f.finger !== n.finger) different.push({ n, played: f.finger }); }
    }
    if (seen < 3 || seen < 0.25 * asked) return skill('fingering', 'unsure', [`I could clearly see the finger for ${seen} of ${asked} notes.`]);
    const detail = [`I could clearly see the finger for ${seen} of ${asked} notes.`];
    for (const d of different.slice(0, 6)) detail.push(`Bar ${d.n.bar}, ${d.n.name.slice(0, -1)} in the ${d.n.hand} hand: you used ${d.played}, the sheet says ${d.n.finger}.`);
    if (different.length > 6) detail.push(`And ${different.length - 6} more like that.`);
    return skill('fingering', grade(share(seen - different.length, seen), 0.85, 0.5), detail, different.map((d) => d.n.bar));
  }

  // ---- The one tip ----
  // The four bars or fewer that hold the most trouble.
  function practice(section, bars, speed, hands) {
    const list = bars.filter((b) => b >= section.fromBar && b <= section.toBar);
    if (!list.length) return { fromBar: section.fromBar, toBar: section.toBar, hands: hands || section.hands, speed };
    let best = [list[0], 0];
    for (const b of list) {
      const inside = list.filter((x) => x >= b && x < b + 4).length;
      if (inside > best[1]) best = [b, inside];
    }
    const last = Math.max(...list.filter((x) => x >= best[0] && x < best[0] + 4));
    return { fromBar: best[0], toBar: last, hands: hands || section.hands, speed };
  }

  function chooseTip(section, skills, stage, extra) {
    const make = (name, key, bars, hands) => {
      const t = TIPS[key];
      return { skill: name, title: t.title, text: t.text, exercise: t.exercise, bars: uniq(bars), suggest: practice(section, bars, t.speed, hands) };
    };
    const { notes, rhythm, articulation, dynamics, voicing, fingering } = skills;
    if (stage === 'notes') return notes.result === 'off' ? make('notes', 'notes', notes.bars, extra.hand) : make('rhythm', rhythm.cause, rhythm.bars);
    const music = [['voicing', voicing], ['articulation', articulation], ['dynamics', dynamics]];
    for (const result of ['off', 'close']) {
      if (result === 'close' && notes.result === 'close') return make('notes', 'fewNotes', notes.bars, extra.hand);
      if (rhythm.result === result && (result === 'close' || rhythm.cause === 'pause')) return make('rhythm', rhythm.cause, rhythm.bars);
      const found = music.find(([, s]) => s.result === result);
      if (found) return make(found[0], found[1].cause, found[1].bars, found[0] === 'voicing' ? 'both' : null);
    }
    if (fingering.result === 'off' || fingering.result === 'close') return make('fingering', 'fingering', fingering.bars);
    return make('notes', music.some(([, s]) => s.result === 'unsure') && !music.some(([, s]) => s.result === 'good') ? 'unsure' : 'good', []);
  }

  // ---- Everything together ----
  function assess(section, performance, { fingers = null } = {}) {
    const mic = performance.source === 'mic';
    const heard = performance.notes;
    const refuse = (why) => ({ ok: false, reason: REFUSED[why] });
    if (!section.notes.length || heard.length < Math.min(3, section.notes.length)) return refuse('silent');
    const written = writtenChords(section);
    const played = playedChords(heard);
    const found = match(written, played);
    if (!found) return refuse('lost');

    const { path } = found;
    const firstChord = path[0].i;
    const lastChord = path[path.length - 1].i;
    const results = new Map();
    // Stopping early isn't the same as missing notes, once at least a bar is left out.
    const barOf = (i) => written[i].notes[0].bar;
    const stopped = barOf(lastChord) < barOf(written.length - 1) ? barOf(lastChord) : null;
    const began = barOf(firstChord) > barOf(0) ? barOf(firstChord) : null;
    written.forEach((c, i) => {
      const skipped = (stopped !== null && i > lastChord) || (began !== null && i < firstChord);
      for (const n of c.notes) results.set(n.id, { id: n.id, status: 'missed', skipped, played: null, playedMidi: null, timing: null, offBeats: 0, touch: null, finger: null });
    });

    const rhythm = judgeRhythm(path, written, played, found.beat, mic);
    const used = new Set();
    path.forEach((step, k) => {
      for (const { w, p, right } of step.fit.pairs) {
        if (!p) continue;
        used.add(p.index);
        Object.assign(results.get(w.id), { status: right ? 'right' : 'wrong', played: p.index, playedMidi: p.midi, timing: rhythm.timing[k].result, offBeats: rhythm.timing[k].off });
      }
    });

    const judged = section.notes.filter((n) => !results.get(n.id).skipped);
    const rights = judged.filter((n) => results.get(n.id).status === 'right');
    // Sounds that aren't in the music. Faint overtones from a microphone aren't the player's.
    const chordOf = new Map(played.flatMap((c, j) => c.notes.map((n) => [n.index, j])));
    const lowest = Math.min(...section.notes.map((n) => n.midi));
    const finished = played[path[path.length - 1].j].time + found.beat;
    // Three sounds a microphone picks up that aren't extra keys, all seen in real takes.
    const notPlayed = (n) => {
      const short = n.end - n.start < 0.2;
      if (short && n.start > finished) return true;               // the tap on Stop
      if (short && n.midi < lowest - 2) return true;              // the thump of a key landing
      return section.notes.some((w) => {                          // a held note heard a second time
        const r = results.get(w.id);
        if (w.midi !== n.midi || r.status !== 'right') return false;
        const since = n.start - heard[r.played].start;
        return since > 0 && since < 0.9 * w.beats * found.beat;
      });
    };
    const extras = heard.map((n, index) => ({ ...n, index })).filter((n) => {
      if (used.has(n.index)) return false;
      if (!mic) return true;
      const overtone = heard.some((o) => o !== n && Math.abs(o.start - n.start) < 0.15 && [12, 19, 24, 28].includes(n.midi - o.midi));
      return n.sure >= 0.5 && !overtone && !notPlayed(n);
    }).map((n) => {
      const near = path.reduce((a, b) => (Math.abs(b.j - chordOf.get(n.index)) < Math.abs(a.j - chordOf.get(n.index)) ? b : a));
      return { index: n.index, midi: n.midi, bar: barOf(near.i) };
    });
    // Too little of it fits: this was something else. Someone who leaves out many notes but
    // plays the rest correctly is a beginner, not lost.
    const needed = rights.length >= 0.75 * heard.length ? 0.3 : 0.5;
    if (rights.length < Math.min(4, section.notes.length) || rights.length < needed * judged.length ||
      rights.length < 0.25 * section.notes.length || rights.length < 0.35 * heard.length) return refuse('lost');

    // Going back over a bar leaves a whole run of spare notes in one place. That's a restart, not wrong notes.
    let restart = false;
    const jumps = path.slice(1).filter((s, k) => s.j - path[k].j > 3);
    if (jumps.length) restart = true;
    if (path[0].j > 3) restart = true;
    const strayExtras = restart
      ? extras.filter((e) => !jumps.concat(path[0]).some((s) => { const k = path.indexOf(s); const j = chordOf.get(e.index); return j < s.j && j > (k ? path[k - 1].j : -1) && s.j - (k ? path[k - 1].j : -1) > 3; }))
      : extras;

    const wrongNotes = judged.filter((n) => results.get(n.id).status !== 'right');
    const noteShare = share(rights.length, judged.length + 0.5 * strayExtras.length);
    const noteDetail = [];
    const label = (n) => `${n.name.slice(0, -1)} in the ${n.hand} hand`;
    for (const n of wrongNotes.slice(0, 6)) {
      const r = results.get(n.id);
      noteDetail.push(r.status === 'wrong' ? `Bar ${n.bar}: I heard a different key instead of ${label(n)}.` : `Bar ${n.bar}: I didn't hear ${label(n)}.`);
    }
    if (wrongNotes.length > 6) noteDetail.push(`And ${wrongNotes.length - 6} more.`);
    for (const e of strayExtras.slice(0, 3)) noteDetail.push(`Bar ${e.bar}: I also heard ${KEY_NAMES[e.midi % 12]}, which isn't written there.`);
    if (strayExtras.length > 3) noteDetail.push(`And ${strayExtras.length - 3} more extra notes.`);
    if (restart) noteDetail.push('You went back over a part, which is fine. I judged the last time through.');
    if (stopped !== null) noteDetail.push(`You stopped in bar ${stopped}, so I only judged up to there.`);
    if (began !== null) noteDetail.push(`You started in bar ${began}, so I judged from there.`);
    const troubleBars = [...wrongNotes.map((n) => n.bar), ...strayExtras.map((e) => e.bar)];
    let noteResult = !wrongNotes.length && !strayExtras.length ? 'good' : grade(noteShare, mic ? 0.94 : 0.97, 0.85);
    // A loud left hand can hide tune notes from a microphone, so then the balance is the news.
    const voicing = judgeVoicing(section, written, results, heard, mic);
    const hidden = wrongNotes.filter((n) => n.hand === 'right' && results.get(n.id).status === 'missed').length;
    if (mic && noteResult === 'off' && voicing.result === 'off' && hidden >= 0.7 * wrongNotes.length && rights.length >= 0.6 * judged.length) noteResult = 'close';

    const notesSkill = skill('notes', noteResult, noteDetail, troubleBars);
    if (noteResult === 'good' && troubleBars.length) notesSkill.text = 'Nearly every note was right';

    const pathBar = (k) => barOf(path[k].i);
    const uneven = rhythm.timing.map((t, k) => ({ t, k })).filter(({ t, k }) => t.result !== 'ok' && !rhythm.pauses.includes(k));
    const drifting = rhythm.change > 1.2 || rhythm.change < 0.83;
    const pauses = rhythm.pauses.filter((k) => !(restart && path[k].j - path[k - 1].j > 3));
    let rhythmSkill;
    if (rhythm.count < 4) rhythmSkill = skill('rhythm', 'unsure');
    else {
      const steadyShare = 1 - uneven.length / rhythm.count;
      const detail = [];
      if (pauses.length) detail.push(`You paused in ${barList(pauses.map(pathBar))}.`);
      if (drifting) detail.push(rhythm.change < 1 ? 'You got faster along the way.' : 'You got slower along the way.');
      if (uneven.length) detail.push(`Some notes were early or late in ${barList(uneven.map(({ k }) => pathBar(k)))}.`);
      const even = grade(steadyShare, 0.88, 0.7);
      const cause = even === 'off' ? 'rhythm' : pauses.length ? 'pause' : drifting ? 'drift' : 'rhythm';
      const result = even === 'good' && (pauses.length || drifting) ? 'close' : even;
      const bars = cause === 'pause' ? pauses.map(pathBar) : cause === 'drift' ? [] : uneven.map(({ k }) => pathBar(k));
      rhythmSkill = skill('rhythm', result, detail, result === 'good' ? [] : bars, cause);
    }

    const skills = {
      notes: notesSkill,
      rhythm: rhythmSkill,
      articulation: judgeTouch(section, results, heard, rhythm.beat, mic),
      dynamics: judgeDynamics(section, results, heard),
      voicing,
      fingering: judgeFingers(section, results, fingers),
    };
    const stage = noteResult === 'off' || rhythmSkill.result === 'off' ? 'notes' : 'music';
    // When one hand has nearly all the trouble, practice that hand alone.
    const inLeft = wrongNotes.filter((n) => n.hand === 'left').length;
    const hand = section.hands === 'both' && wrongNotes.length >= 3 ? (inLeft >= 0.8 * wrongNotes.length ? 'left' : inLeft <= 0.2 * wrongNotes.length ? 'right' : null) : null;
    return {
      ok: true, reason: null, stage, restart, stopped,
      tempo: { bpm: Math.round(60 / rhythm.beat), steady: rhythmSkill.result === 'good' },
      notes: section.notes.map((n) => results.get(n.id)), extras: strayExtras, skills,
      tip: chooseTip(section, skills, stage, { hand }),
    };
  }

  const api = { assess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoAssess = api;
})(typeof self !== 'undefined' ? self : this);
