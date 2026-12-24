// Makes fake piano recordings with known answers: decaying notes with overtones,
// a key release, room echo and background noise. Real pianos and rooms are messier.
(function (root) {
  'use strict';
  const FRERE_JACQUES = [
    [60, 1], [62, 1], [64, 1], [60, 1], [60, 1], [62, 1], [64, 1], [60, 1],
    [64, 1], [65, 1], [67, 2], [64, 1], [65, 1], [67, 2],
  ];

  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // held: share of each beat the key is down (above 1 overlaps the next note)
  // level: peak size of a note, or a function of 0..1 through the tune
  function play(opts) {
    const o = Object.assign({
      sampleRate: 48000, beat: 0.5, held: 0.9, level: 0.15, noise: 0.0008, echo: 0.35,
      echoSeconds: 0.4, jitter: 0.012, seed: 1, tune: FRERE_JACQUES,
    }, opts);
    const rnd = random(o.seed);
    const sr = o.sampleRate;
    const beats = o.tune.reduce((a, n) => a + n[1], 0);
    const out = new Float32Array(Math.ceil(sr * (beats * o.beat + 2)));
    const notes = [];
    let t = 0.6;
    o.tune.forEach(([midi, len], i) => {
      const start = t + (rnd() - 0.5) * 2 * o.jitter;
      const base = typeof o.level === 'function' ? o.level(i / (o.tune.length - 1)) : o.level;
      const level = base * (0.92 + 0.16 * rnd());
      const off = start + len * o.beat * o.held;
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      const s0 = Math.floor(start * sr);
      const s1 = Math.min(out.length, Math.floor((off + 0.4) * sr));
      for (let s = s0; s < s1; s++) {
        const x = s / sr - start;
        if (x < 0) continue;
        let v = 0;
        for (let h = 1; h <= 6; h++) {
          v += Math.sin(2 * Math.PI * f0 * h * x) * Math.pow(0.5, h - 1) * Math.exp(-x * (0.8 + 0.5 * h));
        }
        const attack = Math.min(1, x / 0.004);
        const release = s / sr > off ? Math.exp(-(s / sr - off) / 0.03) : 1;
        out[s] += (v * attack * release * level) / 1.6;
      }
      notes.push({ start, midi, held: o.held });
      t += len * o.beat;
    });
    // Room echo: several delayed copies feeding back, dying away over echoSeconds.
    const dry = out.slice();
    for (const ms of [29.7, 37.1, 41.1, 43.7]) {
      const d = Math.floor((ms / 1000) * sr);
      const g = Math.pow(10, (-3 * (ms / 1000)) / o.echoSeconds);
      const line = new Float32Array(out.length);
      for (let s = d; s < out.length; s++) {
        line[s] = dry[s - d] + g * line[s - d];
        out[s] += (o.echo * 0.25) * line[s];
      }
    }
    for (let s = 0; s < out.length; s++) out[s] += (rnd() - 0.5) * 2 * o.noise;
    return { samples: out, sampleRate: sr, notes };
  }

  const api = { play, FRERE_JACQUES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoSynth = api;
})(typeof self !== 'undefined' ? self : this);
