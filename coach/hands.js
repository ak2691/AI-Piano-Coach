// Watches the hands from above the keyboard and works out which finger played each note.
(function (root) {
  'use strict';

  // ---- The keyboard. One unit is the width of a white key.
  const WHITE = [0, 2, 4, 5, 7, 9, 11];
  // Black keys do not sit evenly over the gaps: how far each centre is from the gap.
  const BLACK_SHIFT = { 1: -0.1, 3: 0.1, 6: -0.14, 8: 0, 10: 0.14 };
  const BLACK_HALF = 0.29;
  const BLACK_END = 0.63; // black keys cover this much of the key length, from the far end
  const KEY_LENGTH = 6.38; // a white key is this many widths long

  const isBlack = (midi) => !WHITE.includes(midi % 12);
  // Number of white keys below this one.
  const whiteIndex = (midi) => Math.floor(midi / 12) * 7 + WHITE.filter((p) => p < midi % 12).length;
  const whiteMidi = (index) => Math.floor(index / 7) * 12 + WHITE[index % 7];
  const keyCentre = (midi) => whiteIndex(midi) + (isBlack(midi) ? BLACK_SHIFT[midi % 12] : 0.5);

  function solve(a, b) {
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) < 1e-10) return null;
      [a[c], a[p]] = [a[p], a[c]];
      [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const k = a[r][c] / a[c][c];
        for (let j = c; j < n; j++) a[r][j] -= k * a[c][j];
        b[r] -= k * b[c];
      }
    }
    return b.map((v, i) => v / a[i][i]);
  }

  // The flat-to-flat mapping that sends each `from` point to its `to` point.
  function homography(from, to) {
    const a = [];
    const b = [];
    from.forEach((p, i) => {
      const q = to[i];
      a.push([p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x]);
      a.push([0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y]);
      b.push(q.x, q.y);
    });
    return solve(a, b);
  }
  function project(h, p) {
    const w = h[6] * p.x + h[7] * p.y + 1;
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  }

  // The corners must go round in order without crossing. Seen from above they go clockwise.
  function goodCorners(corners) {
    if (!Array.isArray(corners) || corners.length !== 4) return false;
    if (!corners.every((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y))) return false;
    return corners.every((p, i) => {
      const q = corners[(i + 1) % 4];
      const r = corners[(i + 2) % 4];
      return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 1e-4;
    });
  }

  // Both directions between the picture and the keys: u counts white keys, v is 0 far to 1 near.
  function mapper(calibration) {
    const { corners, lowMidi, highMidi } = calibration || {};
    if (!goodCorners(corners) || !(highMidi > lowMidi)) return null;
    const low = whiteIndex(lowMidi);
    const high = whiteIndex(highMidi) + 1;
    const flat = [{ x: low, y: 0 }, { x: high, y: 0 }, { x: high, y: 1 }, { x: low, y: 1 }];
    const toKeys = homography(corners, flat);
    const toPicture = homography(flat, corners);
    if (!toKeys || !toPicture) return null;
    return {
      low, high,
      keys: (p) => { const q = project(toKeys, p); return { u: q.x, v: q.y }; },
      picture: (u, v) => project(toPicture, { x: u, y: v }),
    };
  }

  // u is measured in white keys from the left end of the marked keys, v from 0 (far) to 1 (near).
  function keyAt(calibration, point) {
    const map = mapper(calibration);
    if (!map) return null;
    const { u, v } = map.keys(point);
    if (!(u >= map.low && u < map.high && v >= 0 && v <= 1)) return null;
    let midi = whiteMidi(Math.floor(u));
    if (v < BLACK_END) {
      const over = [midi - 1, midi + 1].find((m) => isBlack(m) && Math.abs(u - keyCentre(m)) <= BLACK_HALF
        && m > calibration.lowMidi && m < calibration.highMidi);
      if (over) midi = over;
    }
    return { midi, u: u - map.low, v };
  }

  // Key outlines in the picture, white keys first, for drawing the grid.
  function keyShapes(calibration) {
    const map = mapper(calibration);
    if (!map) return [];
    const shapes = [];
    for (let midi = calibration.lowMidi; midi <= calibration.highMidi; midi++) {
      const c = keyCentre(midi);
      const black = isBlack(midi);
      const half = black ? BLACK_HALF : 0.5;
      const end = black ? BLACK_END : 1;
      shapes.push({
        midi, black,
        points: [[c - half, 0], [c + half, 0], [c + half, end], [c - half, end]].map(([u, v]) => map.picture(u, v)),
      });
    }
    return shapes.sort((a, b) => a.black - b.black);
  }

  // ---- Left or right hand
  // With palms down, the order wrist, first knuckle, last knuckle turns one way for a right hand
  // and the other way for a left hand, however the camera is turned. About +1 right, -1 left.
  function turn(points) {
    const [w, a, b] = [points[0], points[5], points[17]];
    const [ax, ay, bx, by] = [a.x - w.x, a.y - w.y, b.x - w.x, b.y - w.y];
    const size = Math.hypot(ax, ay) * Math.hypot(bx, by) || 1;
    return Math.max(-1, Math.min(1, (ax * by - ay * bx) / size / 0.35));
  }

  // Gives each hand a side from its shape, then its place. Drops a hand that was found twice.
  function sortSides(hands, shapeOf, placeOf) {
    const list = hands.filter((h) => h && h.points && h.points.length === 21)
      .map((hand) => ({ hand, shape: shapeOf(hand.points), place: placeOf(hand.points) }))
      .sort((a, b) => (b.hand.score || 0) - (a.hand.score || 0)).slice(0, 2);
    if (list.length === 2) {
      const [a, b] = list.map((l) => l.hand.points);
      const size = Math.hypot(a[0].x - a[9].x, a[0].y - a[9].y) || 1;
      const apart = a.reduce((s, p, i) => s + Math.hypot(p.x - b[i].x, p.y - b[i].y), 0) / 21;
      if (apart < size * 0.35) list.pop();
    }
    if (list.length === 1) {
      const { hand, shape } = list[0];
      const side = Math.abs(shape) > 0.25 ? (shape > 0 ? 'right' : 'left') : hand.side;
      return [{ ...hand, side, sideSure: Math.abs(shape) }];
    }
    if (!list.length) return [];
    const [a, b] = list;
    const lean = a.shape - b.shape + Math.max(-0.5, Math.min(0.5, a.place - b.place));
    const sideSure = Math.min(1, Math.abs(lean));
    return [
      { ...a.hand, side: lean > 0 ? 'right' : 'left', sideSure },
      { ...b.hand, side: lean > 0 ? 'left' : 'right', sideSure },
    ];
  }

  // ---- Which finger played each note
  // Fingers are numbered 0 to 4 for the left thumb to little finger, then 5 to 9 for the right.
  const TIPS = [4, 8, 12, 16, 20];
  const CHORD = 0.045; // notes starting this close together (seconds) are solved together
  const NOBODY = -3.2; // how well "none of the fingers I can see" explains a note
  const addLogs = (a, b) => (a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));

  function toKeyboard(frames, map) {
    return frames.filter((f) => f && Number.isFinite(f.t)).map((f) => {
      const onKeys = (f.hands || []).filter((h) => h && h.points && h.points.length === 21).map((h) => ({
        side: h.side, score: h.score,
        points: h.points.map((p) => { const q = map.keys(p); return { x: q.u, y: q.v * KEY_LENGTH }; }),
      }));
      const tips = new Array(10).fill(null);
      for (const h of sortSides(onKeys, turn, (points) => points[9].x / 6)) {
        if (h.sideSure > 0.2) TIPS.forEach((i, k) => { tips[(h.side === 'right' ? 5 : 0) + k] = h.points[i]; });
      }
      return { t: f.t, tips };
    }).sort((a, b) => a.t - b.t);
  }

  // How well a fingertip fits a key. `slip` is the sideways shift caused by the camera seeing
  // the tip from an angle, larger on black keys because they stand higher.
  function fit(tip, midi, slip) {
    const black = isBlack(midi);
    const end = BLACK_END * KEY_LENGTH;
    let centre = keyCentre(midi);
    let off;
    if (black) off = Math.max(0, tip.y - end - 0.4, -0.9 - tip.y);
    else {
      off = Math.max(0, tip.y - KEY_LENGTH - 0.6, -0.4 - tip.y);
      // Between the black keys only a strip of the white key is free.
      if (tip.y < end - 0.5) {
        const left = isBlack(midi - 1) ? keyCentre(midi - 1) + BLACK_HALF : centre - 0.5;
        const right = isBlack(midi + 1) ? keyCentre(midi + 1) - BLACK_HALF : centre + 0.5;
        centre = (centre + (left + right) / 2) / 2;
      }
    }
    const dx = tip.x - slip * (black ? 2 : 1) - centre;
    return Math.max(-9, -0.5 * (dx / (black ? 0.3 : 0.34)) ** 2 - 0.5 * (off / 0.5) ** 2);
  }

  function between(track, from, to) {
    let a = 0;
    let b = track.length;
    while (a < b) { const m = (a + b) >> 1; if (track[m].t < from) a = m + 1; else b = m; }
    const out = [];
    for (; a < track.length && track[a].t <= to; a++) out.push(track[a]);
    return out;
  }

  // Average movement of one fingertip from picture to picture.
  function movement(list, f) {
    let sum = 0;
    let n = 0;
    for (let i = 1; i < list.length; i++) {
      const [p, q] = [list[i - 1].tips[f], list[i].tips[f]];
      if (p && q) { sum += Math.hypot(p.x - q.x, p.y - q.y); n++; }
    }
    return n ? sum / n : 0;
  }

  // The pictures that matter for one note.
  function lookAt(track, note, when) {
    const long = Math.min(0.16, Math.max(0.05, (note.end || 0) - note.start)) * 1000;
    const seen = between(track, when - 50, when + long).map((f) => ({ tips: f.tips, weight: f.t < when ? 0.5 : 1 }));
    const before = between(track, when - 170, when - 20);
    // The finger that plays comes down and then rests, so it slows more than its neighbours.
    const settle = TIPS.concat(TIPS).map((_, f) => (before.length > 1 && seen.length > 1
      ? Math.max(-0.4, Math.min(0.4, movement(before, f) - movement(seen, f))) : 0));
    return { seen, settle };
  }

  function scoresFor(look, midi, slip) {
    const out = new Array(10).fill(-Infinity);
    for (let f = 0; f < 10; f++) {
      let sum = 0, weight = 0, total = 0, sx = 0, sxx = 0;
      for (const { tips, weight: w } of look.seen) {
        total += w;
        const tip = tips[f];
        if (!tip) continue;
        sum += w * fit(tip, midi, slip);
        weight += w;
        sx += w * tip.x;
        sxx += w * tip.x * tip.x;
      }
      if (!weight || weight < total * 0.4) continue;
      const jumpy = Math.sqrt(Math.max(0, sxx / weight - (sx / weight) ** 2));
      // More pictures help, but only a little: the tracker repeats its own mistakes.
      out[f] = (sum / weight) * Math.min(1.5, 0.8 + 0.25 * weight) - Math.min(1.5, jumpy * 1.5) + look.settle[f];
    }
    return out;
  }

  // Solves one chord: a finger plays at most one note, and fingers follow the order of the keys.
  // Returns the total evidence and, for each note, the chance of each finger (10 is nobody).
  function solveChord(scores, midis, busy) {
    let beam = [{ used: [], s: 0 }];
    scores.forEach((row, n) => {
      const next = [];
      for (const b of beam) {
        next.push({ used: [...b.used, 10], s: b.s + NOBODY });
        for (let f = 0; f < 10; f++) {
          if (row[f] < -8.5 || b.used.includes(f)) continue;
          let s = b.s + row[f];
          if (busy[f] != null && busy[f] !== midis[n]) s -= 2; // still holding another key
          for (const g of b.used) {
            if (g < 10 && (g < 5) === (f < 5) && (f < 5 ? f > g : f < g)) s -= 4;
            if (g < 10 && g >= 5 && f < 5) s -= 1.5; // hands rarely cross inside a chord
          }
          next.push({ used: [...b.used, f], s });
        }
      }
      beam = next.sort((a, b) => b.s - a.s).slice(0, 120);
    });
    const total = beam.reduce((s, b) => addLogs(s, b.s), -Infinity);
    const chance = midis.map(() => new Array(11).fill(0));
    for (const b of beam) b.used.forEach((f, n) => { chance[n][f] += Math.exp(b.s - total); });
    return { total, chance };
  }

  function fingersFor(frames, calibration, notes, startedAt) {
    const answers = notes.map((_, index) => ({ index, finger: null, hand: null, sure: 0 }));
    const map = mapper(calibration);
    if (!map || !frames || !frames.length || !notes.length) return answers;
    const track = toKeyboard(frames, map);
    const chords = [];
    notes.map((n, index) => ({ n, index })).sort((a, b) => a.n.start - b.n.start).forEach((item) => {
      const last = chords[chords.length - 1];
      if (last && item.n.start - last[0].n.start <= CHORD) last.push(item); else chords.push([item]);
    });
    chords.forEach((c) => c.sort((a, b) => a.n.midi - b.n.midi));

    // Solves the whole take for one guess of the sideways slip.
    const run = (looks, slipAt) => {
      const busy = new Array(10).fill(null);
      const until = new Array(10).fill(-1);
      let evidence = 0;
      const chances = chords.map((chord, c) => {
        for (let f = 0; f < 10; f++) if (until[f] < chord[0].n.start + 0.06) busy[f] = null;
        const midis = chord.map((i) => i.n.midi);
        const rows = midis.map((midi, k) => scoresFor(looks[c][k], midi, slipAt(keyCentre(midi))));
        const { total, chance } = solveChord(rows, midis, busy);
        evidence += total;
        chance.forEach((row, k) => {
          const f = row.findIndex((p) => p > 0.8);
          if (f >= 0 && f < 10) { busy[f] = midis[k]; until[f] = chord[k].n.end || 0; }
        });
        return chance;
      });
      return { evidence, chances };
    };

    // Sound and picture can be out of step. Pick the shift that explains the whole take best.
    let looks = null;
    let best = -Infinity;
    for (const lag of [0, -30, 30, -60, 60]) {
      const l = chords.map((c) => c.map((i) => lookAt(track, i.n, startedAt + i.n.start * 1000 + lag)));
      const e = run(l, () => 0).evidence - Math.abs(lag) / 30;
      if (e > best) { best = e; looks = l; }
    }

    // The camera sees raised fingertips slightly off to the side, more so away from its middle.
    // Try the likely amounts and weigh each by how well it explains all the notes.
    const middle = map.keys({
      x: calibration.corners.reduce((s, c) => s + c.x, 0) / 4, y: calibration.corners.reduce((s, c) => s + c.y, 0) / 4,
    }).u;
    const tries = [];
    for (const spread of [0, 0.015, 0.03]) {
      for (let i = -4; i <= 4; i++) {
        const shift = i * 0.15;
        const r = run(looks, (u) => shift + spread * (u - middle));
        tries.push({ chances: r.chances, w: r.evidence - 0.5 * (shift / 0.25) ** 2 });
      }
    }
    const top = Math.max(...tries.map((t) => t.w));
    let sum = 0;
    // Halved, because neighbouring notes share the same tracking mistakes.
    tries.forEach((t) => { t.w = Math.exp((t.w - top) * 0.5); sum += t.w; });

    chords.forEach((chord, c) => chord.forEach((item, k) => {
      const row = new Array(10).fill(0);
      tries.forEach((t) => row.forEach((_, f) => { row[f] += (t.chances[c][k][f] * t.w) / sum; }));
      const f = row.indexOf(Math.max(...row));
      const count = looks[c][k].seen.filter((s) => s.tips[f]).length;
      const sure = row[f] * (count >= 3 ? 1 : count === 2 ? 0.9 : count ? 0.7 : 0);
      const answer = answers[item.index];
      answer.sure = Math.min(0.99, sure);
      if (sure >= 0.4) { answer.finger = (f % 5) + 1; answer.hand = f < 5 ? 'left' : 'right'; }
    }));
    return answers;
  }

  // ---- Browser only
  let loading = null;
  let tracker = null;
  let delegate = null;
  let lastStamp = 0;

  // The tracker insists that times only go up.
  const stamp = () => { lastStamp = Math.max(lastStamp + 1, performance.now()); return lastStamp; };

  function load(baseUrl) {
    if (loading) return loading;
    loading = (async () => {
      const at = (name) => new URL('mediapipe/' + name, new URL(baseUrl, document.baseURI)).href;
      const { HandLandmarker } = await import(at('vision_bundle.mjs'));
      const files = { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') };
      const blank = document.createElement('canvas');
      blank.width = blank.height = 64;
      blank.getContext('2d').fillRect(0, 0, 64, 64);
      let problem = null;
      for (const kind of ['GPU', 'CPU']) {
        let made = null;
        try {
          made = await HandLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: at('hand_landmarker.task'), delegate: kind },
            runningMode: 'VIDEO', numHands: 2,
            minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
          });
          // Some graphics chips only fail on the first picture, so try one now.
          made.detectForVideo(blank, stamp());
          tracker = made;
          delegate = kind;
          return;
        } catch (error) {
          problem = error;
          if (made) try { made.close(); } catch (_) { /* already broken */ }
        }
      }
      throw problem;
    })();
    loading.catch(() => { loading = null; });
    return loading;
  }

  function detect(video, t) {
    const found = tracker.detectForVideo(video, stamp());
    const hands = found.landmarks.map((points, i) => {
      const label = found.handedness && found.handedness[i] && found.handedness[i][0];
      return {
        // The tracker expects a mirrored selfie, so its label is the wrong way round here.
        side: label && label.categoryName === 'Left' ? 'right' : 'left',
        score: label ? label.score : 0,
        points: points.map(({ x, y, z }) => ({ x, y, z })),
      };
    });
    const [w, h] = [video.videoWidth, video.videoHeight];
    const shape = (points) => turn(points.map((p) => ({ x: p.x * w, y: p.y * h })));
    // Which way the keys run is not known here, so only the shape counts.
    return { t, hands: sortSides(hands, shape, () => 0).map(({ side, score, points }) => ({ side, score, points })) };
  }

  // One loop for each video, shared by everyone watching it, so no picture is worked on twice.
  const loops = new Map();

  function watch(video, onFrame) {
    let loop = loops.get(video);
    if (!loop) {
      const listeners = new Set();
      loop = { listeners, stop: startLoop(video, (frame) => listeners.forEach((fn) => fn(frame))) };
      loops.set(video, loop);
    }
    const listener = (frame) => onFrame(frame);
    loop.listeners.add(listener);
    return {
      stop() {
        loop.listeners.delete(listener);
        if (!loop.listeners.size && loops.get(video) === loop) { loop.stop(); loops.delete(video); }
      },
    };
  }

  function startLoop(video, emit) {
    let running = true;
    let handle = 0;
    let lastTime = -1;
    const modern = typeof video.requestVideoFrameCallback === 'function';
    const ask = () => {
      if (running) handle = modern ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step);
    };
    function step(now, info) {
      if (!running) return;
      const fresh = modern || video.currentTime !== lastTime;
      if (tracker && fresh && video.readyState >= 2 && video.videoWidth) {
        lastTime = video.currentTime;
        const clock = performance.now();
        const sane = (t) => Number.isFinite(t) && t <= clock + 5 && t > clock - 1000;
        const t = info && sane(info.captureTime) ? info.captureTime
          : info && sane(info.presentationTime) ? info.presentationTime : Math.min(now, clock);
        try { emit(detect(video, t)); } catch (error) { console.warn('Hand tracking skipped a picture', error); }
      }
      // Asking again only now means pictures that arrive meanwhile are dropped, not queued.
      ask();
    }
    ask();
    return () => {
      running = false;
      if (modern) video.cancelVideoFrameCallback(handle); else cancelAnimationFrame(handle);
    };
  }

  const api = {
    load, watch, keyAt, fingersFor, keyShapes, goodCorners, isBlack, get delegate() { return delegate; },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoHands = api;
})(typeof self !== 'undefined' ? self : this);
