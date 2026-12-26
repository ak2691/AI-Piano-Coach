// Pretend hands: a 3D model plays notes with known fingers and a pretend camera films it.
// Sizes are in millimetres. Kept apart from hands.js so the two cannot share a mistake.
'use strict';

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.between = (lo, hi) => lo + (hi - lo) * next();
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

const W = 23.5;
const NAMES = [0, 2, 4, 5, 7, 9, 11];
const BLACK_X = { 1: 21.2, 3: 49.3, 6: 90.7, 8: 117.5, 10: 144.3 }; // centres, from the left edge of C
function keyX(midi) {
  const pc = midi % 12;
  return Math.floor(midi / 12) * 7 * W + (pc in BLACK_X ? BLACK_X[pc] : (NAMES.indexOf(pc) + 0.5) * W);
}
const black = (midi) => midi % 12 in BLACK_X;

// ---- What is played, for one hand
const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12];
const USUAL = { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] };
const SCALES = [
  { start: 0, ...USUAL }, { start: 7, ...USUAL }, { start: 4, ...USUAL },
  { start: 5, right: [1, 2, 3, 4, 1, 2, 3, 4], left: USUAL.left },
];
function partFor(rng, side, base, beats, beat) {
  const notes = [];
  let at = 0;
  const put = (midi, finger, length) => notes.push({
    midi, finger, hand: side, start: at * beat + rng.normal() * 0.008, end: (at + length * 0.92) * beat,
  });
  while (at < beats) {
    const kind = rng();
    if (kind < 0.5) { // five-finger position on any key
      const root = base + rng.pick([0, 2, 4, 5, 7]);
      let spot = Math.floor(rng() * 5);
      for (let i = 0; i < 8; i++) {
        put(root + MAJOR[spot], side === 'right' ? spot + 1 : 5 - spot, 0.5);
        at += 0.5;
        const step = rng.pick([-2, -1, -1, 1, 1, 2]);
        spot = spot + step < 0 || spot + step > 4 ? spot - Math.sign(step) : spot + step;
      }
    } else if (kind < 0.75) { // a scale with the thumb passing under
      const s = rng.pick(SCALES);
      const up = rng() < 0.5;
      for (let i = 0; i < 8; i++) {
        const k = up ? i : 7 - i;
        put(base - 5 + s.start + MAJOR[k], s[side][k], 0.5);
        at += 0.5;
      }
    } else {
      for (let i = 0; i < 3; i++) {
        const root = base + rng.pick([0, 2, 4, 5, 7]);
        const [tones, fingers] = rng.pick([[[0, 4, 7], [1, 3, 5]], [[0, 7], [1, 5]], [[0, 5, 9], [1, 3, 5]], [[0, 12], [1, 5]]]);
        tones.forEach((t, k) => put(root + t, side === 'right' ? fingers[k] : fingers[fingers.length - 1 - k], 1));
        at += 1;
      }
    }
  }
  return notes;
}

// ---- The hand. Natural fingertip places from the middle fingertip of a right hand; y grows to the player.
const REST = [[-47, 38], [-22, 6], [0, 0], [21, 5], [41, 22]];
const LIFT = 14;

function movesFor(rng, notes, side) {
  const flip = side === 'right' ? 1 : -1;
  const size = rng.between(0.9, 1.08);
  const rest = REST.map(([x, y]) => [x * flip * size, y * size]);
  const groups = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const g = groups[groups.length - 1];
    if (g && n.start - g.t < 0.05) g.notes.push(n); else groups.push({ t: n.start, notes: [n] });
  }
  const reach = rng.between(95, 125);
  for (const g of groups) {
    const anyBlack = g.notes.some((n) => black(n.midi));
    g.targets = g.notes.map((n) => ({
      f: n.finger - 1, end: n.end,
      x: keyX(n.midi) + rng.normal() * (black(n.midi) ? 1.5 : 3),
      y: black(n.midi) ? rng.between(65, 88) : (anyBlack ? 98 : reach) + (n.finger === 1 ? 14 : 0) + rng.normal() * 4,
      z: black(n.midi) ? 8 : 0,
    }));
    g.x = g.targets.reduce((s, t) => s + t.x - rest[t.f][0], 0) / g.targets.length;
    g.y = g.targets.reduce((s, t) => s + t.y - rest[t.f][1], 0) / g.targets.length;
  }
  const ease = (a) => { const t = Math.max(0, Math.min(1, a)); return t * t * (3 - 2 * t); };
  const wander = REST.map(() => [rng.between(0, 6), rng.between(3, 6)]);
  return (t) => {
    let i = groups.findIndex((g) => g.t > t);
    if (i < 0) i = groups.length;
    const now = groups[Math.max(0, i - 1)];
    const next = groups[Math.min(groups.length - 1, i)];
    // The hand leaves for the next keys over the last part of the gap.
    const travel = Math.max(0.05, Math.min(0.16, (next.t - now.t) * 0.7));
    const go = ease((t - (next.t - 0.01 - travel)) / travel);
    const mix = (a, b) => a.map((v, k) => v + (b[k] - v) * go);
    const place = (g, f, on) => {
      const hit = on && g.targets.find((q) => q.f === f);
      if (hit) return [hit.x, hit.y, hit.z];
      const [phase, speed] = wander[f];
      return [g.x + rest[f][0] + 2 * Math.sin(t * speed + phase), g.y + rest[f][1], LIFT + 4 * Math.sin(t * speed * 1.3 + phase)];
    };
    return {
      flip, size, hand: mix([now.x, now.y], [next.x, next.y]),
      tips: REST.map((_, f) => mix(place(now, f, now.targets.some((q) => q.f === f && t < q.end)), place(next, f, true))),
    };
  };
}

function pointsOf({ hand, tips, flip, size }) {
  const points = [[hand[0] - 5 * flip, hand[1] + 175 * size, 45]];
  const knuckles = [[-38, 120], [-24, 88], [-2, 84], [18, 90], [36, 100]]
    .map(([x, y], f) => [hand[0] + x * flip * size, hand[1] + y * size, f ? 48 : 30]);
  tips.forEach((tip, f) => {
    const top = [tip[0], tip[1] + 3, tip[2] + 9]; // the tracker marks the nail, not the touching point
    const k = knuckles[f];
    const mid = (a, up) => k.map((v, i) => v + (top[i] - v) * a + (i === 2 ? up : 0));
    points.push(k, mid(0.45, 12), mid(0.76, 8), top);
  });
  return points;
}

// ---- The camera
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((v) => v / Math.hypot(...a));
function camera({ from, at, roll, focal }) {
  // Right and down in the picture follow the keys' right and the player's side, then get rolled.
  const ahead = unit(sub(at, from));
  const down = unit(sub([0, 1, 0], ahead.map((v) => v * ahead[1])));
  const side = cross(down, ahead);
  const right = side[0] < 0 ? side.map((v) => -v) : side;
  const [c, s] = [Math.cos(roll), Math.sin(roll)];
  return (p) => {
    const d = sub(p, from);
    const depth = dot(d, ahead);
    const [x, y] = [(focal * dot(d, right)) / depth, (focal * dot(d, down)) / depth];
    return { x: 0.5 + x * c - y * s, y: 0.5 + ((x * s + y * c) * 4) / 3, z: 0 };
  };
}
const VIEWS = {
  above: (r) => ({ from: [r.between(-60, 60), r.between(50, 130), r.between(650, 900)], roll: 0 }),
  tilted: (r) => ({ from: [r.between(-280, 280), r.between(250, 450), r.between(600, 800)], roll: r.between(-0.15, 0.15) }),
  rotated: (r) => ({ from: [r.between(-200, 200), r.between(50, 300), r.between(650, 850)], roll: r.between(0.4, 1.5) * r.pick([-1, 1]) }),
  far: (r) => ({ from: [r.between(-200, 200), r.between(-350, -150), r.between(600, 800)], roll: Math.PI + r.between(-0.2, 0.2) }),
};

// Options: view, hands, fps, noise (mm), drop (0..1), offset (ms), hidden (0..1), swap (0..1), bpm, beats
function take(seed, options = {}) {
  const rng = random(seed);
  const o = {
    view: 'above', hands: 'both', fps: 30, noise: 3, drop: 0.05, offset: rng.between(-60, 60),
    hidden: 0, swap: 0, bpm: rng.between(60, 100), beats: 16, ...options,
  };
  const sides = o.hands === 'both' ? ['left', 'right'] : [o.hands];
  const parts = sides.map((side) => ({ side, notes: partFor(rng, side, side === 'left' ? 45 : 62, o.beats, 60 / o.bpm) }));
  const notes = parts.flatMap((p) => p.notes).sort((a, b) => a.start - b.start);
  const lowMidi = 36;
  const highMidi = 84;
  const [x0, x1] = [keyX(lowMidi) - W / 2, keyX(highMidi) + W / 2];
  const middle = (x0 + x1) / 2;
  const { from, roll } = VIEWS[o.view](rng);
  const film = camera({ from: [middle + from[0], from[1], from[2]], at: [middle, 90, 0], roll, focal: 0.62 });
  const corners = [[x0, 0], [x1, 0], [x1, 150], [x0, 150]]
    .map(([x, y]) => { const p = film([x + rng.normal() * 2, y + rng.normal() * 2, 0]); return { x: p.x, y: p.y }; });
  const movers = parts.map((p) => ({
    side: p.side, at: movesFor(rng, p.notes, p.side),
    drift: Array.from({ length: 21 }, () => [0, 0, 0]), hides: [0, 0, 0, 0, 0],
  }));
  const frames = [];
  const startedAt = 5000;
  const end = Math.max(...notes.map((n) => n.end)) + 0.5;
  const part = o.noise * 0.7;
  const keep = Math.exp(-1 / o.fps / 0.4);
  for (let t = -0.5; t < end; t += 1 / o.fps) {
    const lost = rng() < o.drop;
    const when = t + rng.normal() * 0.003;
    const hands = [];
    for (const m of movers) {
      // Some of the error wanders slowly, as a real tracker's does, so averaging cannot remove it.
      m.drift = m.drift.map((d) => d.map((v) => v * keep + rng.normal() * part * Math.sqrt(1 - keep * keep)));
      m.hides = m.hides.map((h) => (h > 0 ? h - 1 / o.fps : rng() < o.hidden / o.fps ? rng.between(0.4, 1.2) : 0));
      if (rng() < o.drop / 2) continue;
      hands.push({
        side: rng() < o.swap ? (m.side === 'left' ? 'right' : 'left') : m.side, score: rng.between(0.7, 0.99),
        points: pointsOf(m.at(when)).map((p, i) => {
          // A hidden finger is still reported, just badly.
          const hidden = i > 0 && m.hides[Math.floor((i - 1) / 4)] > 0;
          return film(p.map((v, k) => v + m.drift[i][k] * (hidden ? 5 : 1) + rng.normal() * part * (hidden ? 2.5 : 1)));
        }),
      });
    }
    if (rng() < 0.5) hands.reverse();
    if (!lost) frames.push({ t: startedAt + when * 1000 + o.offset, hands });
  }
  return { frames, notes, startedAt, calibration: { corners, lowMidi, highMidi } };
}

function score(takes, fingersFor) {
  const r = { notes: 0, answered: 0, right: 0, sure: 0, sureRight: 0 };
  for (const t of takes) {
    for (const a of fingersFor(t.frames, t.calibration, t.notes, t.startedAt)) {
      const n = t.notes[a.index];
      const ok = a.finger === n.finger && a.hand === n.hand;
      r.notes++;
      if (a.finger) { r.answered++; if (ok) r.right++; }
      if (a.sure >= 0.6) { r.sure++; if (ok) r.sureRight++; }
    }
  }
  return {
    notes: r.notes, accuracy: r.right / (r.answered || 1), cannotTell: 1 - r.answered / r.notes,
    sureShare: r.sure / r.notes, sureAccuracy: r.sure ? r.sureRight / r.sure : 1,
  };
}

module.exports = { take, score };
