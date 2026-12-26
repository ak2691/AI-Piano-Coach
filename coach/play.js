// Plays the sheet music, or the player's own notes, with recorded piano sounds.
(function (root) {
  'use strict';
  const { levelAt } = root.PianoScore;
  const SAMPLES = { A2: 45, C3: 48, Ds3: 51, Fs3: 54, A3: 57, C4: 60, Ds4: 63, Fs4: 66, A4: 69, C5: 72, Ds5: 75 };
  let context = null;
  let files = null;
  let sounds = null;
  let current = null;

  // iPhones only allow sound that starts from a tap, so call this first in a tap.
  function wake() {
    if (!context) context = new (root.AudioContext || root.webkitAudioContext)();
    context.resume();
    return context;
  }

  // Fetching can start early. Turning the files into sound waits for the first tap.
  function load(baseUrl) {
    if (!files) {
      files = Promise.all(Object.entries(SAMPLES).map(async ([name, midi]) => {
        const reply = await fetch(`${baseUrl}salamander/${name}.mp3`);
        if (!reply.ok) throw new Error('The piano sounds couldn\'t be loaded.');
        return { midi, data: await reply.arrayBuffer() };
      })).catch((e) => { files = null; throw e; });
    }
    return files;
  }
  async function ready() {
    const list = await load(root.PianoPlay.baseUrl);
    if (!sounds) sounds = await Promise.all(list.map(async (s) => ({ midi: s.midi, buffer: await context.decodeAudioData(s.data.slice(0)) })));
    return sounds;
  }

  function strike(to, out, midi, at, seconds, loud) {
    const sound = sounds.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));
    const source = to.createBufferSource();
    source.buffer = sound.buffer;
    source.playbackRate.value = Math.pow(2, (midi - sound.midi) / 12);
    // Soft notes are duller as well as quieter, like on a real piano.
    const tone = to.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 900 + 9000 * loud * loud;
    const gain = to.createGain();
    const end = at + Math.max(0.06, seconds);
    gain.gain.setValueAtTime(0.05 + 0.6 * Math.pow(loud, 1.6), at);
    gain.gain.setTargetAtTime(0, end, 0.05);
    source.connect(tone).connect(gain).connect(out);
    source.start(at);
    source.stop(end + 0.4);
  }

  // notes: [{ midi, start, end, loud }] in seconds. onTime gets the time now being heard.
  function run(notes, { onTime = () => {}, onEnd = () => {} } = {}) {
    stop();
    const audio = wake();
    const out = audio.createGain();
    const limiter = audio.createDynamicsCompressor();
    out.connect(limiter).connect(audio.destination);
    const me = { stopped: false, frame: 0 };
    me.stop = () => {
      if (me.stopped) return;
      me.stopped = true;
      cancelAnimationFrame(me.frame);
      out.gain.setTargetAtTime(0, audio.currentTime, 0.02);
      setTimeout(() => { out.disconnect(); limiter.disconnect(); }, 250);
      if (current === me) current = null;
      onEnd();
    };
    current = me;
    ready().then(() => {
      if (me.stopped) return;
      const start = audio.currentTime + 0.12;
      for (const n of notes) strike(audio, out, n.midi, start + n.start, n.end - n.start, n.loud);
      const finish = Math.max(0, ...notes.map((n) => n.end)) + 0.3;
      const tick = () => {
        const now = audio.currentTime - start - (audio.outputLatency || 0);
        if (now > finish) { me.stop(); return; }
        onTime(Math.max(0, now));
        me.frame = requestAnimationFrame(tick);
      };
      tick();
    }).catch((error) => { me.stop(); (root.PianoPlay.onProblem || (() => {}))(error.message); });
    return { stop: me.stop };
  }
  const stop = () => { if (current) current.stop(); };

  // How the written section should sound, as plain notes in seconds.
  function written(section, bpm) {
    const beat = 60 / bpm;
    return section.notes.map((n) => {
      const held = n.staccato ? 0.42 : n.slur !== null && !n.slurEnd ? 1.02 : 0.9;
      const level = levelAt(section, n.at) ?? 0.5;
      const loud = 0.2 + 0.65 * level + (n.accent ? 0.15 : 0) - (n.hand === 'left' ? 0.12 : 0);
      const start = (n.at - section.from) * beat;
      return { midi: n.midi, start, end: start + n.beats * beat * held, loud: Math.max(0.1, Math.min(1, loud)) };
    });
  }
  function playSection(section, { bpm = section.tempo, onBeat = () => {}, onEnd } = {}) {
    return run(written(section, bpm), { onTime: (t) => onBeat(section.from + (t * bpm) / 60), onEnd });
  }

  // Plays back what the coach heard. The loudest note becomes loud and the rest follow.
  function playNotes(notes, { onEnd } = {}) {
    const top = Math.max(...notes.map((n) => n.loudness));
    const first = Math.min(...notes.map((n) => n.start));
    return run(notes.map((n) => ({ midi: n.midi, start: n.start - first, end: n.end - first, loud: Math.max(0.1, Math.min(1, 0.9 + (n.loudness - top) / 28)) })), { onEnd });
  }

  // Clicks one bar. Finishes half a beat before the player should start.
  function countIn({ bpm, beats, onBeat = () => {} }) {
    stop();
    const audio = wake();
    const start = audio.currentTime + 0.1;
    const beat = 60 / bpm;
    let timer = 0;
    const out = audio.createGain();
    out.connect(audio.destination);
    for (let i = 0; i < beats; i++) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = i ? 1200 : 1700;
      gain.gain.setValueAtTime(0.25, start + i * beat);
      gain.gain.exponentialRampToValueAtTime(0.001, start + i * beat + 0.05);
      tone.connect(gain).connect(out);
      tone.start(start + i * beat);
      tone.stop(start + i * beat + 0.06);
    }
    let done;
    const finished = new Promise((resolve) => { done = resolve; });
    const tick = () => {
      const now = (audio.currentTime - start) / beat;
      if (now >= beats - 0.5) { done(true); return; }
      if (now >= 0) onBeat(Math.floor(now) + 1);
      timer = setTimeout(tick, 25);
    };
    tick();
    return { finished, stop() { clearTimeout(timer); out.disconnect(); done(false); } };
  }

  root.PianoPlay = { baseUrl: '../vendor/', load, wake, playSection, playNotes, countIn, stop, written };
})(self);
