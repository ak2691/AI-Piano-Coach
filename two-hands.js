// The two-hand test page: shows the piece, plays it, and records one take of each kind.
(function () {
  'use strict';
  const { NOTES, TAKES, loudnessAt } = window.PianoPiece;
  const { openStore, startRecording, wav, saveFiles } = window.PianoRecorder;
  const store = openStore('piano-two-hands');
  const $ = (id) => document.getElementById(id);
  const MAX_SECONDS = 120;
  const BEAT = 0.75;             // seconds per beat when the page plays the piece
  const wide = matchMedia('(min-width: 760px)');

  let takes = {};                // by take id, one of each
  let recorder = null;
  let busy = false;
  let playing = null;

  const say = (text) => { $('status').textContent = text; };
  const problem = (text) => { $('message').textContent = text; };
  const chosen = () => document.querySelector('input[name=take]:checked').value;

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function drawSheet() {
    $('sheet').replaceChildren(window.PianoGrandStaff.draw({ perRow: wide.matches ? 4 : 2, names: $('names').checked }));
  }

  // ---- Playing the piece ----
  function hear() {
    if (playing) { stopHearing(); return; }
    stopListening();
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const start = context.currentTime + 0.15;
    for (const n of NOTES) {
      const at = start + n.at * BEAT;
      const length = n.beats * BEAT * (n.staccato ? 0.45 : n.slur !== null ? 1 : 0.92);
      const loud = 0.04 * Math.pow(5, loudnessAt(n.at)) * (n.accent ? 2 : 1) * (n.hand === 'left' ? 0.6 : 1);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(loud, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(loud * 0.35, at + Math.max(0.02, length));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.02, length) + 0.07);
      gain.connect(context.destination);
      // A few overtones, so low notes can be heard on a phone speaker.
      [1, 0.5, 0.25, 0.12].forEach((share, k) => {
        const tone = context.createOscillator();
        const level = context.createGain();
        tone.frequency.value = 440 * Math.pow(2, (n.midi - 69) / 12) * (k + 1);
        level.gain.value = share;
        tone.connect(level).connect(gain);
        tone.start(at);
        tone.stop(at + length + 0.1);
      });
    }
    const seconds = Math.max(...NOTES.map((n) => n.at + n.beats)) * BEAT + 0.4;
    playing = { context, timer: setTimeout(stopHearing, seconds * 1000) };
    $('hear').textContent = 'Stop';
  }

  function stopHearing() {
    if (!playing) return;
    clearTimeout(playing.timer);
    playing.context.close();
    playing = null;
    $('hear').textContent = 'Hear it';
  }

  let player = null;
  function stopListening() {
    if (player) { player.pause(); URL.revokeObjectURL(player.src); player = null; }
  }
  function listen(take) {
    stopHearing();
    stopListening();
    player = new Audio(URL.createObjectURL(wav(take)));
    player.play().catch(() => problem('The take couldn\'t be played.'));
  }

  // ---- Recording ----
  function lock(locked) {
    document.querySelectorAll('input[name=take], #hear, #send, #list button').forEach((i) => { i.disabled = locked; });
  }

  async function begin() {
    problem('');
    stopHearing();
    stopListening();
    busy = true;
    $('record').disabled = true;
    lock(true);
    say('Waiting for the microphone…');
    try {
      recorder = await startRecording(() => {
        problem('The phone stopped the microphone, so the take ended early.');
        finish();
      });
      recorder.take = chosen();
      $('record').textContent = 'Stop';
      $('record').classList.add('on');
      $('music').scrollIntoView({ behavior: 'smooth' });
      tick();
    } catch (error) {
      lock(false);
      say('Not recording.');
      problem(error.name === 'NotAllowedError'
        ? 'The microphone is blocked. Allow it for this page in your browser settings, then try again.'
        : error.name === 'NotFoundError' ? 'No microphone was found.' : error.message);
    }
    busy = false;
    $('record').disabled = false;
  }

  function tick() {
    if (!recorder) { $('level').style.transform = 'scaleX(0)'; return; }
    const level = Math.max(0, Math.min(1, (20 * Math.log10(recorder.peak + 1e-6) + 60) / 60));
    $('level').style.transform = `scaleX(${level})`;
    const text = `Recording: ${Math.floor(recorder.seconds())} seconds`;
    if ($('status').textContent !== text) say(text);
    if (recorder.seconds() >= MAX_SECONDS) { finish(); return; }
    requestAnimationFrame(tick);
  }

  async function finish() {
    if (!recorder) return;
    const rec = recorder;
    recorder = null;
    $('record').disabled = true;
    $('record').textContent = 'Record';
    $('record').classList.remove('on');
    try {
      const { samples, sampleRate } = await rec.stop();
      if (samples.length < sampleRate * 5) throw new Error('That take was too short to be the whole piece, so it wasn\'t kept.');
      const pcm = new Int16Array(samples.length);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        peak = Math.max(peak, Math.abs(samples[i]));
        pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
      }
      if (peak < 0.003) throw new Error('That take was almost silent, so it wasn\'t kept. Move the phone closer or turn the piano up.');
      const take = { id: rec.take, time: Date.now(), sampleRate, pcm, autoVolume: rec.autoVolume };
      takes[take.id] = take;
      say('Saved on this phone.');
      if (peak > 0.99) problem('That take was too loud for the microphone. Turn the piano down a little and record all the takes again.');
      try {
        await store.run('readwrite', (s) => s.put(take));
      } catch (error) {
        problem('This take couldn\'t be saved. Send it before you close the page.');
      }
      const next = TAKES.find((t) => !takes[t.id]);
      if (next) document.querySelector(`input[value=${next.id}]`).checked = true;
      render();
    } catch (error) {
      say('');
      problem(error.message);
    }
    lock(false);
    $('record').disabled = false;
  }

  async function remove(take) {
    if (!confirm(`Delete “${TAKES.find((t) => t.id === take.id).title}”? This can't be undone.`)) return;
    try { await store.run('readwrite', (s) => s.delete(take.id)); } catch (e) { /* it was never saved */ }
    delete takes[take.id];
    render();
  }

  // ---- Page ----
  function render() {
    for (const t of TAKES) {
      document.querySelector(`input[value=${t.id}] + span small`).textContent = takes[t.id] ? '✓' : '';
    }
    $('instruction').textContent = TAKES.find((t) => t.id === chosen()).how;
    const done = TAKES.filter((t) => takes[t.id]);
    $('saved').hidden = !done.length;
    $('send').textContent = done.length === TAKES.length ? 'Send all six recordings' : `Send recordings (${done.length} of ${TAKES.length})`;
    $('list').replaceChildren(...done.map((t) => {
      const take = takes[t.id];
      const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick });
      return el('div', { className: 'take row between', style: 'padding:8px 0' },
        el('span', { textContent: `${t.title}, ${Math.round(take.pcm.length / take.sampleRate)} s` }),
        el('span', { className: 'row' }, button('Listen', () => listen(take)), button('Delete', () => remove(take))));
    }));
  }

  document.querySelector('.styles').append(...TAKES.map((t, i) => el('label', {},
    el('input', { type: 'radio', name: 'take', value: t.id, checked: i === 0, onchange: render }),
    el('span', {}, `${i + 1}. ${t.title}`, el('small', {})))));
  $('hear').onclick = hear;
  $('names').onchange = drawSheet;
  wide.onchange = drawSheet;
  $('record').onclick = () => { if (recorder) finish(); else if (!busy) begin(); };
  $('send').onclick = () => saveFiles(TAKES.filter((t) => takes[t.id]).map((t) => takes[t.id]), (t) => `two-hands-${t.id}.wav`);

  drawSheet();
  render();
  store.run('readonly', (s) => s.getAll()).then((saved) => {
    for (const t of saved) if (!takes[t.id]) takes[t.id] = t;
    $('how').open = !saved.length;
    const next = TAKES.find((t) => !takes[t.id]);
    if (next && !recorder && !busy) document.querySelector(`input[value=${next.id}]`).checked = true;
    render();
  }).catch(() => problem('This browser can\'t save takes, so send them before you close the page.'));
})();
