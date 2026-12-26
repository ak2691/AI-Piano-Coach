// Turns a microphone recording of a piano, chords and all, into a list of notes.
//
// A small neural network (Basic Pitch) says which keys probably went down and roughly when.
// Everything the coach judges finely, the exact start, the loudness and the end, is then
// measured from the sound itself, because the network's own numbers are too coarse for that.
//
// The model and the way its windows are cut and joined come from Basic Pitch,
// Copyright 2022 Spotify AB, Apache License 2.0, https://github.com/spotify/basic-pitch-ts
// Changed here: rewritten in plain JavaScript, with new note finding.
(function (root) {
  'use strict';

  const RATE = 22050;          // the network only knows this sample rate
  const HOP = 256;             // samples between two answers of the network
  const WINDOW = 43844;        // samples it hears at once, giving 172 answers
  const EDGE = 15;             // answers thrown away at both ends, where it hears too little
  // Basic Pitch steps by a length that is not a whole number of answers, so its times drift.
  // A step of exactly 141 answers keeps every answer on one even grid.
  const KEEP = 141;
  const KEYS = 88;
  const LOWEST = 21;

  const BLOCK = 64;            // samples per step of our own measurements, 3 ms
  const BLOCK_SECONDS = BLOCK / RATE;
  const HARMONICS = 8;
  const ATTACK = 0.14;         // seconds of sound used to measure loudness
  const SAME_PRESS = 0.085;    // two starts of one key closer than this are one press
  const TOGETHER = 0.045;      // starts closer than this are measured as one chord

  const toDb = (power) => 10 * Math.log10(Math.max(power, 1e-14));
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  function percentile(values, p) {
    if (!values.length) return NaN;
    const s = Array.from(values).sort((a, b) => a - b);
    return s[Math.round((s.length - 1) * p)];
  }

  // ---- Thumps ----
  // On a music stand the phone also feels each key land, as a low thump. The network hears it as a
  // very low note and gives it the overtones of the real ones, so sound below the piece is removed.
  function cutLow(samples, sampleRate, lowestMidi) {
    const out = Float32Array.from(samples);
    const turn = (2 * Math.PI * 0.78 * 440 * 2 ** ((lowestMidi - 69) / 12)) / sampleRate;
    const cos = Math.cos(turn);
    for (const q of [0.541, 1.307]) {        // two gentle filters that together make one steep, even one
      const alpha = Math.sin(turn) / (2 * q);
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      for (let i = 0; i < out.length; i++) {
        const x = out[i];
        const y = (((1 + cos) / 2) * (x - 2 * x1 + x2) + 2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha);
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        out[i] = y;
      }
    }
    return out;
  }

  // ---- Sample rate ----
  // Changes the sample rate, first removing the high sounds the new rate can't hold,
  // which would otherwise fold down and look like notes. Times stay the same.
  function resample(samples, from, to) {
    if (from === to) return Float32Array.from(samples);
    const ratio = from / to;
    const cutoff = 0.46 * Math.min(1, to / from);          // in cycles per input sample
    const reach = Math.ceil(16 * Math.max(1, ratio));
    const PHASES = 512;
    const table = new Float32Array((reach + 1) * PHASES + 1);
    for (let i = 0; i < table.length; i++) {
      const x = i / PHASES;
      const sinc = x ? Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x) : 2 * cutoff;
      table[i] = x < reach ? sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / reach)) : 0;
    }
    const out = new Float32Array(Math.floor((samples.length * to) / from));
    for (let i = 0; i < out.length; i++) {
      const at = i * ratio;
      const last = Math.min(samples.length - 1, Math.floor(at + reach));
      let sum = 0;
      for (let j = Math.max(0, Math.ceil(at - reach)); j <= last; j++) {
        sum += samples[j] * table[Math.round(Math.abs(j - at) * PHASES)];
      }
      out[i] = sum;
    }
    return out;
  }

  // ---- The network ----
  let loading = null;

  function addScript(url) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = url;
      tag.onload = resolve;
      tag.onerror = () => { tag.remove(); reject(new Error('missing ' + url)); };
      document.head.append(tag);
    });
  }

  async function prepare(baseUrl) {
    if (!root.tf) await addScript(baseUrl + 'tfjs/tf.min.js');
    const tf = root.tf;
    for (const backend of ['webgl', 'cpu']) {
      let model = null;
      try {
        if (!await tf.setBackend(backend)) continue;
        await tf.ready();
        model = await tf.loadGraphModel(baseUrl + 'basic-pitch/model.json');
        // A first run on silence warms it up, and shows whether this graphics chip can do it at all.
        const result = await runWindow(tf, model, new Float32Array(WINDOW));
        if (result.onsets.every(Number.isFinite)) return { tf, model };
      } catch (error) {
        if (backend === 'cpu') throw error;
      }
      if (model) model.dispose();
    }
    throw new Error('no backend');
  }

  function load(baseUrl) {
    if (!loading) {
      loading = prepare(baseUrl).catch((cause) => {
        loading = null;        // so the player can try again
        throw new Error('The listening part could not be loaded. Check your connection and try again.', { cause });
      });
    }
    return loading.then(() => undefined);
  }

  async function runWindow(tf, model, samples) {
    const [frames, onsets] = tf.tidy(() => model.execute(
      tf.tensor3d(samples, [1, WINDOW, 1]), ['Identity_1', 'Identity_2']));
    try {
      return { frames: await frames.data(), onsets: await onsets.data() };
    } finally {
      frames.dispose();
      onsets.dispose();
    }
  }

  // How likely each key is sounding (frames) and going down (onsets), every 256 samples.
  // `run` gets one window of sound and gives both for that window.
  async function hear(samples, run, onProgress) {
    const count = Math.ceil(samples.length / HOP);
    const frames = new Float32Array(count * KEYS);
    const onsets = new Float32Array(count * KEYS);
    for (let first = 0; first < count; first += KEEP) {
      const input = new Float32Array(WINDOW);
      const from = (first - EDGE) * HOP;
      input.set(samples.subarray(Math.max(0, from), from + WINDOW), Math.max(0, -from));
      const result = await run(input);
      const rows = Math.min(KEEP, count - first);
      frames.set(result.frames.subarray(EDGE * KEYS, (EDGE + rows) * KEYS), first * KEYS);
      onsets.set(result.onsets.subarray(EDGE * KEYS, (EDGE + rows) * KEYS), first * KEYS);
      onProgress(Math.min(1, (first + KEEP) / count));
    }
    return { count, frames, onsets };
  }

  // ---- Measuring single tones in the sound ----
  // Piano strings are stiff, so their overtones are a little higher than exact multiples.
  const stiffness = (midi) => Math.exp(0.0926 * midi - 13.64);
  const toneOf = (midi, h, cents) => 440 * 2 ** ((midi - 69 + cents / 100) / 12) * h * Math.sqrt(1 + stiffness(midi) * h * h);

  function measurer(samples) {
    const blocks = Math.ceil(samples.length / BLOCK);
    const bands = new Map();
    const windows = new Map();

    // Shifts one tone down to zero pitch, so its strength can be read off with simple sums.
    function band(freq) {
      const key = Math.round(freq * 10);
      let found = bands.get(key);
      if (found) return found;
      found = { re: new Float32Array(blocks), im: new Float32Array(blocks) };
      const turn = (2 * Math.PI * freq) / RATE;
      const cr = Math.cos(turn);
      const ci = -Math.sin(turn);
      for (let b = 0; b < blocks; b++) {
        let r = Math.cos(turn * b * BLOCK);
        let i = -Math.sin(turn * b * BLOCK);
        let re = 0;
        let im = 0;
        const stop = Math.min(samples.length, (b + 1) * BLOCK);
        for (let s = b * BLOCK; s < stop; s++) {
          re += samples[s] * r;
          im += samples[s] * i;
          const next = r * cr - i * ci;
          i = r * ci + i * cr;
          r = next;
        }
        found.re[b] = re;
        found.im[b] = im;
      }
      bands.set(key, found);
      return found;
    }

    function shape(size) {
      let w = windows.get(size);
      if (!w) {
        w = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size));
        windows.set(size, w);
      }
      return w;
    }

    // Power of one tone around a moment. A longer window tells close tones apart better.
    function power(freq, centre, seconds) {
      const { re, im } = band(freq);
      const size = Math.max(4, Math.round(seconds / BLOCK_SECONDS));
      const w = shape(size);
      const from = Math.round(centre / BLOCK_SECONDS - size / 2);
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i++) {
        const at = from + i;
        if (at < 0 || at >= blocks) continue;
        a += re[at] * w[i];
        b += im[at] * w[i];
      }
      const scale = 2 / (size * BLOCK * 0.5);
      return ((a * a + b * b) * scale * scale) / 2;
    }
    return { power };
  }

  // How much of a tone leaks into a measurement made `off` Hz away from it.
  function leak(off, seconds) {
    const x = Math.abs(off) * seconds;
    if (x < 0.01) return 1;
    if (x >= 2) return 0;
    if (Math.abs(x - 1) < 0.01) return 0.25;
    return (Math.sin(Math.PI * x) / (Math.PI * x * (1 - x * x))) ** 2;
  }

  // Overtones of a typical piano note, adding up to 1. High notes have fewer strong ones.
  function overtones(midi) {
    const fall = 1.6 + clamp((midi - 48) / 24, 0, 2) * 1.2;
    const raw = Array.from({ length: HARMONICS }, (_, i) => (i + 1) ** -fall);
    const sum = raw.reduce((a, b) => a + b, 0);
    return raw.map((x) => x / sum);
  }

  // ---- From the network's answers to notes ----
  function decode(samples, heard, options = {}) {
    const { count, frames, onsets } = heard;
    const expected = options.expected && options.expected.length ? new Set(options.expected) : null;
    const seconds = samples.length / RATE;
    const ear = measurer(samples);
    const wanted = (midi) => !!expected && expected.has(midi);

    // Room noise, from the quietest moments, skipping the pure zeros of a starting microphone.
    const levels = [];
    for (let from = 0; from + 1024 <= samples.length; from += 1024) {
      let sum = 0;
      let last = 0;
      for (let i = from; i < from + 1024; i++) {
        const d = samples[i] - last;       // takes out rumble far below the piano
        last = 0.99 * last + 0.01 * samples[i];
        sum += d * d;
      }
      if (sum > 1e-9) levels.push(toDb(sum / 1024));
    }
    const noiseDb = levels.length ? percentile(levels, 0.05) : -140;
    const loudDb = levels.length ? percentile(levels, 0.95) : -140;

    // 1. Moments where the network thinks a key may have gone down. Kept generous.
    let found = [];
    for (let k = 0; k < KEYS; k++) {
      let last = null;
      for (let f = 0; f < count; f++) {
        const on = onsets[f * KEYS + k];
        if (on < 0.2) continue;
        let top = true;
        for (let d = -3; d <= 3 && top; d++) {
          const other = f + d >= 0 && f + d < count ? onsets[(f + d) * KEYS + k] : 0;
          if (other > on || (other === on && d < 0)) top = false;
        }
        if (!top) continue;
        let sum = 0;
        let n = 0;
        for (let d = 1; d <= 9 && f + d < count; d++) { sum += frames[(f + d) * KEYS + k]; n++; }
        const c = { midi: k + LOWEST, on, ring: n ? sum / n : 0, rough: (f * HOP) / RATE };
        if (last && c.rough - last.rough < SAME_PRESS) {
          if (c.on * c.ring > last.on * last.ring) Object.assign(last, c);
          continue;
        }
        found.push(c);
        last = c;
      }
    }

    // A real note both starts and rings. Overtones of other notes may seem to start but hardly ring.
    found = found.filter((c) => (wanted(c.midi) ? c.on > 0.3 && c.ring > 0.32 : c.on > 0.4 && c.ring > 0.37));

    // 2. How far the piano is from standard tuning, so tones are measured where they really are.
    let cents = 0;
    const clear = found.filter((c) => c.on > 0.6 && c.ring > 0.5).sort((a, b) => b.on + b.ring - a.on - a.ring).slice(0, 24);
    if (clear.length >= 3) {
      let best = -Infinity;
      for (let tryCents = -50; tryCents <= 50; tryCents += 10) {
        let score = -Math.abs(tryCents) * 0.002 * clear.length;
        for (const c of clear) {
          for (const h of [1, 2]) score += toDb(ear.power(toneOf(c.midi, h, tryCents), c.rough + 0.2, 0.3)) / 10;
        }
        if (score > best) { best = score; cents = tryCents; }
      }
    }
    const tones = new Map();
    const tonesOf = (midi) => {
      if (!tones.has(midi)) {
        tones.set(midi, Array.from({ length: HARMONICS }, (_, i) => toneOf(midi, i + 1, cents)).filter((f) => f < 8000));
      }
      return tones.get(midi);
    };

    // 3. The exact start: where this key's own tones jump up the most.
    const floor = 10 ** ((noiseDb - 12) / 10);
    for (const c of found) {
      const freqs = tonesOf(c.midi);
      const strength = (t) => freqs.reduce((s, f) => s + ear.power(f, t, 0.024), floor);
      let best = -1;
      c.start = c.rough;
      c.jump = 0;
      for (let t = c.rough - 0.05; t <= c.rough + 0.05; t += BLOCK_SECONDS) {
        const before = strength(t - 0.012);
        const after = strength(t + 0.012);
        const jump = Math.log(after / before) * Math.sqrt(after) * (1 - Math.abs(t - c.rough) * 6);
        if (jump > best) { best = jump; c.start = Math.max(0, t); c.jump = toDb(after) - toDb(before); }
      }
    }
    found.sort((a, b) => a.start - b.start);

    // 4. Loudness. Notes starting together share overtones, so what is new in the sound is
    //    divided between them in the way that explains all their tones best.
    const chords = [];
    for (const c of found) {
      const chord = chords[chords.length - 1];
      if (chord && c.start - chord.notes[0].start < TOGETHER) chord.notes.push(c);
      else chords.push({ notes: [c] });
    }
    chords.forEach((chord, i) => {
      const next = chords[i + 1];
      // Stop measuring before the next notes begin, but never use less than 80 ms.
      const room = next ? next.notes[0].start - chord.notes[chord.notes.length - 1].start : 1;
      measureTones(chord, clamp(room - 0.01, 0.08, ATTACK));
    });
    const templates = shareOut(chords);

    function measureTones(chord, length) {
      const spots = [];
      for (const c of chord.notes) {
        c.fresh = 0;
        c.old = 0;
        c.chord = chord.notes;
        for (const freq of tonesOf(c.midi)) {
          const after = ear.power(freq, c.start + 0.008 + length / 2, length);
          const before = ear.power(freq, c.start - 0.008 - length / 2, length);
          // Which overtones of which notes can be heard at this spot, and how strongly.
          const from = [];
          chord.notes.forEach((o, n) => tonesOf(o.midi).forEach((f, h) => {
            const part = leak(f - freq, length);
            if (part > 1e-4) from.push({ n, h, part });
          }));
          spots.push({ power: Math.max(after - before, after * 0.02) + floor * 0.01, from });
          c.fresh += after;
          c.old += before;
        }
        // How much louder these tones got: right at the start, or over a longer time.
        c.gain = Math.max(c.on > 0.6 ? c.jump : -99, toDb(c.fresh) - toDb(c.old + floor));
      }
      const loud = spots.reduce((m, s) => Math.max(m, s.power), 1e-14);
      chord.scale = loud;                                 // so soft chords teach as much as loud ones
      chord.spots = spots.map((s) => ({ ...s, power: s.power / loud }));
      chord.amount = chord.notes.map(() => 1);
    }

    // Finds each note's strength and, at the same time, what each key of this piano sounds like
    // through this microphone, starting from a typical piano note.
    function shareOut(all) {
      const mix = new Map();
      const typical = new Map();
      for (const c of found) if (!mix.has(c.midi)) { typical.set(c.midi, overtones(c.midi)); mix.set(c.midi, overtones(c.midi)); }
      for (let round = 0; round < 60; round++) {
        const learned = new Map([...typical].map(([midi, t]) => [midi, t.map((x) => x * 0.3)]));
        for (const { notes: members, spots, amount } of all) {
          const pull = amount.map(() => 0);
          const total = amount.map(() => 1e-12);
          const heardAt = members.map(() => new Array(HARMONICS).fill(0));
          const spread = members.map(() => new Array(HARMONICS).fill(1e-9));
          for (const { power, from } of spots) {
            let guess = 1e-9;
            for (const { n, h, part } of from) guess += amount[n] * mix.get(members[n].midi)[h] * part;
            for (const { n, h, part } of from) {
              const share = mix.get(members[n].midi)[h] * part;
              pull[n] += (share * power) / guess;
              total[n] += share;
              heardAt[n][h] += (amount[n] * share * power) / guess;
              spread[n][h] += part;
            }
          }
          members.forEach((c, n) => {
            amount[n] = Math.max(1e-9, (amount[n] * pull[n]) / total[n]);
            const into = learned.get(c.midi);
            if (c.on > 0.5 && c.ring > 0.4) for (let h = 0; h < HARMONICS; h++) into[h] += heardAt[n][h] / spread[n][h];
          });
        }
        if (round < 10 || round > 50) continue;           // settle the strengths before and after learning
        for (const [midi, values] of learned) {
          const sum = values.reduce((a, b) => a + b, 0);
          mix.set(midi, values.map((x) => x / sum));
        }
      }
      for (const { notes: members, amount, scale } of all) {
        members.forEach((c, n) => { c.loudness = toDb(amount[n] * scale); });
      }
      return mix;
    }

    // 5. Decide which are real.
    const loudest = percentile(found.filter((c) => c.on > 0.5).map((c) => c.loudness), 0.9);
    found.forEach((c) => {
      const belief = 0.55 * c.on + 0.45 * c.ring;
      const top = Math.max(...c.chord.map((o) => o.loudness)) - c.loudness;
      // Overtones of a note played at the same moment can pass for a higher key, so such a key has
      // to ring clearly, and more clearly still when it isn't in the piece.
      const over = c.chord.some((o) => o !== c && o.on > 0.4 && [12, 19, 24, 28, 31, 34, 36].includes(c.midi - o.midi));
      c.why = '';
      if (belief < (wanted(c.midi) ? 0.33 : 0.45)) c.why = 'doubt';
      else if (c.loudness < noiseDb - 5 || c.loudness < loudest - 32) c.why = 'faint';
      else if (over && c.ring < (wanted(c.midi) ? 0.36 : 0.48)) c.why = 'overtone';
      else if (top > 15 && c.on < 0.75) c.why = 'overtone';
      else if (c.gain < (c.on > 0.6 ? 0.5 : 2)) c.why = 'no new sound';
      // Below 0.5 means: fine as proof that a written note was played, too weak to call an extra key.
      c.belief = over ? Math.min(belief, 0.2 + 2 * (c.ring - 0.36)) : top > 15 ? Math.min(belief, 0.45) : belief;
    });
    if (options.debug) options.debug({ found, cents, noiseDb, loudDb, loudest });

    // The same key again right after: only believe it when its sound clearly jumped up again.
    const again = (c) => found.some((o) => !o.why && o !== c && o.midi === c.midi && o.start < c.start && c.start - o.start < 0.2);
    for (const c of found) if (!c.why && (c.on < 0.5 || c.gain < 5) && again(c)) c.why = 'same press';

    let notes = [];
    for (const c of found) {
      if (c.why) continue;
      const twin = notes.find((n) => n.midi === c.midi && c.start - n.start < SAME_PRESS);
      if (!twin) notes.push(c);
      else if (c.on > twin.on) notes[notes.indexOf(twin)] = c;
    }
    notes.sort((a, b) => a.start - b.start || a.midi - b.midi);

    // 6. Ends: where the key's own tones suddenly fall faster than strings die away by themselves.
    notes.forEach((note) => {
      const next = notes.find((n) => n.midi === note.midi && n.start > note.start + 0.001);
      Object.assign(note, findEnd(note, next ? next.start : seconds));
    });

    function findEnd(note, limit) {
      const freqs = tonesOf(note.midi);
      const mix = templates.get(note.midi);
      const others = notes.filter((n) => n !== note && n.midi !== note.midi && n.start < limit && (n.end || Infinity) > note.start);
      // Listen only to tones where this note is much stronger than everything else sounding.
      const mine = 10 ** (note.loudness / 10);
      const rivalsAmong = (list) => freqs.map((f) => list.reduce((sum, o) => sum + tonesOf(o.midi).reduce(
        (part, g, h) => part + Math.max(templates.get(o.midi)[h], overtones(o.midi)[h]) * leak(g - f, 0.09), 0) * 10 ** (o.loudness / 10), 0));
      const rivals = rivalsAmong(others);
      const clean = freqs.filter((f, h) => mix[h] > 0.004 && rivals[h] < 0.05 * mine * mix[h]);
      const best = freqs.reduce((top, f, h) => (mix[h] * mine / (rivals[h] + 1e-14) > mix[top] * mine / (rivals[top] + 1e-14) ? h : top), 0);
      const used = clean.length ? clean : [freqs[best]];
      const STEP = 0.01;
      const tracks = freqs.map(() => []);
      const track = [];
      for (let t = note.start + 0.05; t < limit; t += STEP) {
        track.push(toDb(used.reduce((sum, f) => sum + ear.power(f, t, 0.09), 0)));
        freqs.forEach((f, i) => tracks[i].push(toDb(ear.power(f, t, 0.09))));
      }
      if (track.length < 3) return { end: limit, endSure: false };
      const quiet = Math.max(noiseDb - 14, Math.max(...track) - 45);
      const LOOK = 9;          // compare with the sound 90 ms later
      const fall = (line, i) => line[i] - Math.max(...line.slice(i + LOOK, i + LOOK + 12));
      // A damper stops every tone at once. One tone fading alone is just how strings behave, so
      // every tone that no other note could be holding up has to fall too, even the weak ones.
      const allFall = (i) => {
        const t = note.start + 0.05 + i * STEP;
        const held = rivalsAmong(others.filter((o) => o.start < t + 0.25 && (o.end || Infinity) > t - 0.05));
        return tracks.every((line, h) => held[h] > 0.3 * mine * mix[h] || line[i] < noiseDb - 4 || line[i] < loudest - 38 || fall(line, i) > 1);
      };
      for (let i = 0; i < track.length; i++) {
        const now = track[i];
        if (now < quiet + 4) return { end: note.start + 0.05 + i * STEP, endSure: false };
        if (i + LOOK >= track.length) break;
        if (fall(track, i) > 9 && allFall(i)) {
          // The key came up about where the fall begins.
          let at = i;
          while (at < i + LOOK && track[at] > now - 3) at++;
          return { end: Math.min(limit, note.start + 0.04 + at * STEP), endSure: clean.length > 0 };
        }
      }
      return { end: limit, endSure: false };
    }

    return {
      notes: notes.map((n) => ({
        midi: n.midi, start: n.start, end: Math.max(n.end, n.start + 0.03), loudness: n.loudness,
        sure: clamp(n.belief, 0, 1), endSure: n.endSure,
      })),
      noiseDb, loudDb,
    };
  }

  function warningsFor(samples, result) {
    const warnings = [];
    let clipped = 0;
    for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > 0.985) clipped++;
    if (!result.notes.length) {
      warnings.push('No piano notes were heard. Move the microphone closer and try again.');
    } else if (result.loudDb - result.noiseDb < 20) {
      warnings.push('The piano is close to the room noise, so some notes may be missed. Move the microphone closer.');
    }
    if (clipped > 20) warnings.push('The recording is too loud and distorted. Move the microphone further away.');
    return warnings;
  }

  async function transcribe(samples, sampleRate, { expected = null, onProgress = () => {}, debug } = {}) {
    if (!loading) throw new Error('Call load() first.');
    const { tf, model } = await loading;
    let audio = resample(samples, sampleRate, RATE);
    if (expected && expected.length) audio = cutLow(audio, RATE, Math.min(...expected));
    let result = { notes: [], noiseDb: -140, loudDb: -140 };
    if (audio.some((x) => Math.abs(x) > 1e-5)) {
      const heard = await hear(audio, (input) => runWindow(tf, model, input), (p) => onProgress(p * 0.9));
      if (debug) debug(heard, audio);
      result = decode(audio, heard, { expected });
    }
    onProgress(1);
    // startedAt is unknown here: whoever made the recording fills it in.
    return {
      source: 'mic', startedAt: 0, seconds: samples.length / sampleRate,
      notes: result.notes, warnings: warningsFor(samples, result),
    };
  }

  const api = { load, transcribe, resample, cutLow, hear, decode, RATE, WINDOW, KEYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoListen = api;
})(typeof self !== 'undefined' ? self : this);
