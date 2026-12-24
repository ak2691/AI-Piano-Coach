// Turns a microphone recording of a one-note-at-a-time melody into a list of
// notes: when each one starts, its pitch, how loud it is, and how much of the
// time until the next note it keeps sounding. Plain math, no machine learning.
// Works in the browser (window.PianoAnalysis) and in Node (require).
(function (root) {
  'use strict';

  const VERSION = 3;           // raise when results change, so saved takes are redone
  const FRAME = 2048;          // samples per spectrum
  const PITCH_FRAME = 8192;    // longer, to separate neighbouring notes
  const HOP_SECONDS = 0.01;    // one measurement every 10 ms
  const MIN_NOTE_GAP = 0.09;   // two starts closer than this count as one
  const RELEASE_DROP_DB = 18;  // a note has stopped once it falls this far
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const toDb = (x) => 20 * Math.log10(Math.max(x, 1e-7));

  function percentile(values, p) {
    if (!values.length) return NaN;
    const s = Array.from(values).sort((a, b) => a - b);
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
  }
  const median = (values) => percentile(values, 0.5);

  // In-place radix-2 FFT.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const wr = Math.cos((-2 * Math.PI * k) / len);
        const wi = Math.sin((-2 * Math.PI * k) / len);
        for (let i = k; i < n; i += len) {
          const j = i + half;
          const xr = re[j] * wr - im[j] * wi;
          const xi = re[j] * wi + im[j] * wr;
          re[j] = re[i] - xr; im[j] = im[i] - xi;
          re[i] += xr; im[i] += xi;
        }
      }
    }
  }

  // Loudness over time, in dB. Frame f is centred on f * hop.
  function loudnessCurve(samples, hop, sampleRate) {
    const half = Math.round(sampleRate * 0.01);
    const out = new Float32Array(Math.floor(samples.length / hop));
    for (let f = 0; f < out.length; f++) {
      const from = Math.max(0, f * hop - half);
      const to = Math.min(samples.length, f * hop + half);
      let mean = 0;
      for (let i = from; i < to; i++) mean += samples[i];
      mean /= to - from;
      let sum = 0;
      for (let i = from; i < to; i++) sum += (samples[i] - mean) ** 2;
      out[f] = toDb(Math.sqrt(sum / (to - from)));
    }
    return out;
  }

  // How much new sound appears in each frame. New notes make sharp peaks.
  function newSoundCurve(samples, hop, frames, sampleRate) {
    const loBin = Math.ceil((60 * FRAME) / sampleRate);
    const hiBin = Math.floor((5000 * FRAME) / sampleRate);
    const win = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
    const spectra = [];
    let max = 1e-9;
    const re = new Float32Array(FRAME);
    const im = new Float32Array(FRAME);
    for (let f = 0; f < frames; f++) {
      const start = f * hop - FRAME / 2;
      for (let i = 0; i < FRAME; i++) {
        re[i] = (samples[start + i] || 0) * win[i];
        im[i] = 0;
      }
      fft(re, im);
      const mags = new Float32Array(hiBin - loBin);
      for (let b = loBin; b < hiBin; b++) {
        const m = Math.hypot(re[b], im[b]);
        mags[b - loBin] = m;
        if (m > max) max = m;
      }
      spectra.push(mags);
    }
    for (const mags of spectra) {
      for (let b = 0; b < mags.length; b++) mags[b] = Math.log1p((300 * mags[b]) / max);
    }
    const out = new Float32Array(frames);
    for (let f = 2; f < frames; f++) {
      let sum = 0;
      for (let b = 0; b < spectra[f].length; b++) {
        const d = spectra[f][b] - spectra[f - 2][b];
        if (d > 0) sum += d;
      }
      out[f] = sum;
    }
    return out;
  }

  function maxIn(curve, from, to) {
    let m = -Infinity;
    for (let i = Math.max(0, from); i < Math.min(curve.length, to); i++) m = Math.max(m, curve[i]);
    return m;
  }
  function minIn(curve, from, to) {
    let m = Infinity;
    for (let i = Math.max(0, from); i < Math.min(curve.length, to); i++) m = Math.min(m, curve[i]);
    return m;
  }

  function findStarts(flux, db, noiseDb) {
    const loudest = percentile(db, 0.99);
    const strongest = percentile(flux, 0.99);
    const minGap = Math.round(MIN_NOTE_GAP / HOP_SECONDS);
    const starts = [];
    for (let f = 1; f < flux.length - 1; f++) {
      if (flux[f] < maxIn(flux, f - 3, f + 4)) continue;
      const around = flux.subarray(Math.max(0, f - 25), Math.min(flux.length, f + 26));
      if (flux[f] < 0.15 * strongest + 1.3 * median(around)) continue;
      const peak = maxIn(db, f, f + 9);
      if (peak < noiseDb + 8 || peak < loudest - 35) continue;     // room noise
      if (peak - minIn(db, f - 4, f + 2) < 1) continue;            // a key letting go, not a new note
      const last = starts[starts.length - 1];
      if (last !== undefined && f - last < minGap) {
        if (flux[f] > flux[last]) starts[starts.length - 1] = f;
        continue;
      }
      starts.push(f);
    }
    return starts;
  }

  // How strongly the wave repeats, 0 to 1. Knocks and clicks score low.
  function repeats(samples, from, to, sampleRate) {
    const n = Math.min(to, samples.length) - from;
    const minLag = Math.floor(sampleRate / 1400);
    const maxLag = Math.min(Math.floor(sampleRate / 75), Math.floor(n / 2));
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let cross = 0;
      let energy = 0;
      for (let i = from; i < from + n - lag; i += 3) {
        cross += samples[i] * samples[i + lag];
        energy += samples[i] ** 2 + samples[i + lag] ** 2;
      }
      if (energy) best = Math.max(best, (2 * cross) / energy);
    }
    return best;
  }

  function spectrumAt(samples, centre) {
    const re = new Float32Array(PITCH_FRAME);
    const im = new Float32Array(PITCH_FRAME);
    const start = Math.round(centre - PITCH_FRAME / 2);
    for (let i = 0; i < PITCH_FRAME; i++) {
      re[i] = (samples[start + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / PITCH_FRAME));
    }
    fft(re, im);
    return Float32Array.from({ length: PITCH_FRAME / 2 }, (_, b) => Math.hypot(re[b], im[b]));
  }

  // Pitch from the overtones that are new since just before the note, so the
  // last note still ringing doesn't pull the answer towards it.
  // Returns a MIDI note number, or null when there is no clear pitch.
  function findPitch(samples, onset, stop, sampleRate) {
    const from = onset + Math.round(0.03 * sampleRate);
    const to = Math.min(onset + Math.round(0.17 * sampleRate), Math.max(onset + Math.round(0.09 * sampleRate), stop));
    if (repeats(samples, from, to, sampleRate) < 0.5) return null;
    const after = spectrumAt(samples, onset + 0.1 * sampleRate);
    const before = spectrumAt(samples, onset - 0.1 * sampleRate);
    const fresh = after.map((m, b) => Math.max(0, m - before[b]) + 0.15 * m);
    let bestScore = 0;
    let best = null;
    for (let midi = 36; midi <= 96; midi++) {
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      let score = 0;
      for (let h = 1; h <= 6; h++) {
        const lo = Math.floor((f0 * h * 0.98 * PITCH_FRAME) / sampleRate);
        const hi = Math.ceil((f0 * h * 1.02 * PITCH_FRAME) / sampleRate);
        let peak = 0;
        let near = 0;
        const centre = (f0 * h * PITCH_FRAME) / sampleRate;
        for (let b = lo; b <= hi && b < fresh.length; b++) {
          const closeness = Math.max(0, 1 - Math.abs(b - centre) / Math.max(2, 0.03 * centre));
          if (fresh[b] * closeness > peak) { peak = fresh[b] * closeness; near = b; }
        }
        if (near) score += peak * Math.pow(0.75, h - 1);
      }
      if (score > bestScore) { bestScore = score; best = midi; }
    }
    return best;
  }

  // Loudness of the note starting at frame f, and the frame where it stops.
  // Loudness skips the first moment, which is often the knock of the key.
  function soundOf(db, noiseDb, f, end) {
    const loudness = median(db.slice(Math.min(f + 3, db.length - 1), f + 10));
    const drop = Math.min(RELEASE_DROP_DB, Math.max(6, loudness - noiseDb - 5));
    let stop = Math.min(f + 5, end);
    while (stop < end && db[stop] > loudness - drop) stop++;
    return { loudness, stop };
  }

  const noteName = (midi) => (midi === null ? '?' : NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1));

  function slope(xs, ys) {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let top = 0;
    let bottom = 0;
    xs.forEach((x, i) => { top += (x - mx) * (ys[i] - my); bottom += (x - mx) ** 2; });
    return bottom ? top / bottom : 0;
  }

  // A microphone can give pure zeros while it starts up or shuts down. Left in,
  // they look like a silent room and the first real room noise looks like a note.
  function trimZeros(samples) {
    let from = 0;
    let to = samples.length;
    while (from < to && Math.abs(samples[from]) < 1e-6) from++;
    while (to > from && Math.abs(samples[to - 1]) < 1e-6) to--;
    return samples.subarray(from, to);
  }

  function analyze(recording, sampleRate) {
    const samples = trimZeros(recording);
    const hop = Math.round(sampleRate * HOP_SECONDS);
    const hopSeconds = hop / sampleRate;
    const db = loudnessCurve(samples, hop, sampleRate);
    const flux = newSoundCurve(samples, hop, db.length, sampleRate);
    const heard = db.filter((d) => d > -110);   // skip dropouts, which are not room noise
    const noiseDb = heard.length ? percentile(heard, 0.05) : -110;
    const starts = findStarts(flux, db, noiseDb);

    const notes = starts.map((f, i) => {
      const next = starts[i + 1];
      const end = next === undefined ? db.length : next;
      const { loudness, stop } = soundOf(db, noiseDb, f, end);
      const midi = findPitch(samples, f * hop, stop * hop, sampleRate);
      return {
        start: f * hopSeconds,
        end: stop * hopSeconds,
        midi,
        name: noteName(midi),
        loudness,
        // Share of the time until the next note that this one keeps sounding.
        length: next === undefined ? null : Math.min(1, (stop - f) / (next - f)),
      };
    });

    let clipped = 0;
    for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > 0.985) clipped++;

    const lengths = notes.map((n) => n.length).filter((x) => x !== null);
    const louds = notes.map((n) => n.loudness);
    const gaps = notes.slice(1).map((n, i) => n.start - notes[i].start);
    const span = notes.length - 1;
    const loudness = median(louds);
    const warnings = [];
    if (notes.length < 3) warnings.push('Few notes were heard. Move the phone closer or turn the piano up.');
    else if (loudness - noiseDb < 20) warnings.push('The piano is close to the room noise, so note lengths may be wrong.');
    if (clipped > 20) warnings.push('The recording is too loud and distorted. Move the phone further away.');

    return {
      seconds: samples.length / sampleRate,
      noiseDb,
      notes,
      curve: { step: hopSeconds, db: Array.from(db, (x) => Math.round(x * 10) / 10) },
      summary: {
        noteCount: notes.length,
        length: lengths.length ? median(lengths) : null,
        loudness: notes.length ? loudness : null,
        // Change in loudness from the first note to the last, from a fitted line.
        growth: notes.length > 2 ? slope(notes.map((_, i) => i), louds) * span : null,
        noteGap: gaps.length ? median(gaps) : null,
      },
      warnings,
    };
  }

  // Are two groups of takes further apart than repeats of the same style are?
  // minimum: the smallest difference worth calling a difference.
  function compare(a, b, minimum) {
    if (a.length < 2 || b.length < 2) return { result: 'need-more', difference: null, wobble: null };
    const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
    const spread = (v) => Math.max(...v) - Math.min(...v);
    const difference = mean(b) - mean(a);
    const wobble = Math.max(spread(a), spread(b));
    const clear = difference >= Math.max(minimum, 2 * wobble);
    return { result: clear ? 'clear' : 'unclear', difference, wobble };
  }

  const api = { VERSION, analyze, compare, noteName, soundOf, median, slope };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoAnalysis = api;
})(typeof self !== 'undefined' ? self : this);
