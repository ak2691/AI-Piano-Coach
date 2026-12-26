// Plays a section the way a person might, with faults planted on purpose. Used to try the
// coach without a piano, and to test whether it notices each fault.
(function (root) {
  'use strict';
  const { levelAt } = root.PianoScore || require('./score.js');

  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // problems: names, or { type, bars: [from, to] }. mic adds the errors a microphone makes.
  function perform(section, { bpm = section.tempo, seed = 1, problems = [], mic = false } = {}) {
    const rnd = random(seed);
    const wobble = (size) => (rnd() + rnd() + rnd() - 1.5) * size;      // roughly bell-shaped
    const list = problems.map((p) => (typeof p === 'string' ? { type: p } : p));
    const planted = (type, bar) => list.some((p) => p.type === type && (!p.bars || (bar >= p.bars[0] && bar <= p.bars[1])));
    const beat = 60 / bpm;
    const drift = 1 + wobble(0.03);
    const span = section.to - section.from;

    // When each beat of the score is reached.
    const spots = [...new Set(section.notes.map((n) => n.at))];
    const times = new Map();
    let time = 0.8;
    let last = section.from;
    const middleBar = section.bars[Math.floor(section.bars.length / 2)];
    for (const at of spots) {
      const share = (at - section.from) / span;
      const speed = planted('rushing') ? 1 - 0.4 * share : 1 + (drift - 1) * share;
      time += (at - last) * beat * speed;
      if (planted('pause') && at === middleBar.at) time += 2.5 * beat;
      const bar = section.notes.find((n) => n.at === at).bar;
      times.set(at, time + wobble(0.012) + (planted('uneven-rhythm', bar) ? (rnd() < 0.5 ? -1 : 1) * (0.25 + 0.1 * rnd()) * beat : 0));
      last = at;
    }
    const finish = time + (section.to - last) * beat;

    const notes = [];
    const lines = { right: [], left: [] };
    for (const at of spots) for (const hand of ['right', 'left']) if (section.notes.some((n) => n.at === at && n.hand === hand)) lines[hand].push(at);
    section.notes.forEach((n, i) => {
      if (planted('missed-notes', n.bar) && rnd() < 0.4) return;
      const start = times.get(n.at) + wobble(0.01);
      const line = lines[n.hand];
      const following = line[line.indexOf(n.at) + 1];
      const written = following !== undefined && following - n.at <= n.beats + 1e-6 ? times.get(following) : start + n.beats * beat;
      let held = n.staccato ? 0.42 : n.slur !== null && !n.slurEnd ? 1.02 : 0.88;
      if (n.staccato && planted('staccato-too-long', n.bar)) held = 0.92;
      if (n.slur !== null && planted('legato-gaps', n.bar)) held = 0.5;
      const level = planted('flat-dynamics') ? 0.5 : levelAt(section, n.at) ?? 0.5;
      const loudness = -26 + 20 * level + (n.accent && !planted('flat-dynamics') ? 5 : 0) + wobble(1.2) +
        (n.hand === 'left' ? (planted('left-too-loud', n.bar) ? 7 : -4) : 0);
      const wrong = planted('wrong-note', n.bar) && rnd() < 0.35;
      notes.push({ midi: n.midi + (wrong ? (rnd() < 0.5 ? 2 : -1) : 0), start, end: start + Math.max(0.05, (written - start) * (held + wobble(0.05))), loudness, sure: 1, endSure: true, from: i });
      if (planted('extra-notes', n.bar) && rnd() < 0.3) notes.push({ midi: n.midi + 1, start: start + 0.4 * beat, end: start + 0.6 * beat, loudness: loudness - 2, sure: 1, endSure: true });
    });

    if (planted('restart')) {
      // Stumbles in the middle, waits, and plays the last two bars again before going on.
      const bar = section.bars[Math.max(1, Math.floor(section.bars.length / 2))] || section.bars[0];
      const back = section.bars[Math.max(0, section.bars.indexOf(bar) - 2)];
      const cut = times.get(bar.at) ?? finish;
      const again = times.get(back.at) ?? 0.8;
      const shift = cut - again + 1;
      const repeat = notes.filter((n) => n.start >= again - 0.05).map((n) => ({ ...n, start: n.start + shift, end: n.end + shift }));
      notes.splice(0, notes.length, ...notes.filter((n) => n.start < cut - 0.05), ...repeat);
    }

    let heard = notes;
    if (mic) {
      heard = notes.filter(() => rnd() > 0.02).map((n) => ({
        ...n, start: n.start + wobble(0.025), loudness: n.loudness + wobble(2), sure: 0.6 + 0.4 * rnd(),
        end: n.end + 0.03 + wobble(0.05), endSure: rnd() > 0.25,
      }));
      for (const n of notes) if (rnd() < 0.03) heard.push({ midi: n.midi + 12, start: n.start, end: n.end, loudness: n.loudness - 10, sure: 0.4, endSure: false });
    }
    heard = heard.map(({ from, ...n }) => ({ ...n, end: Math.max(n.end, n.start + 0.03) })).sort((a, b) => a.start - b.start);
    return { source: mic ? 'mic' : 'demo', startedAt: 0, seconds: Math.max(finish, ...heard.map((n) => n.end)) + 0.5, notes: heard, warnings: [] };
  }

  const api = { perform, random };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoDemo = api;
})(typeof self !== 'undefined' ? self : this);
