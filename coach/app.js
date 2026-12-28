// The coach page: choose a piece and a part, play it, and show what to work on.
(function () {
  'use strict';
  const { PIECES } = window.PianoLibrary;
  const { parse, section } = window.PianoScore;
  const { assess } = window.PianoAssess;
  const { perform } = window.PianoDemo;
  const Play = window.PianoPlay;
  const Listen = window.PianoListen;
  const Midi = window.PianoMidi;
  const Hands = window.PianoHands;
  const { startRecording, wav, shareFiles } = window.PianoRecorder;
  const VENDOR = '../vendor/';
  const MAX_SECONDS = 300;
  const $ = (id) => document.getElementById(id);
  const view = window.PianoScoreView.create($('sheet'), { baseUrl: VENDOR });

  const SKILLS = { notes: 'Notes', rhythm: 'Rhythm', articulation: 'Short and smooth', dynamics: 'Loud and quiet', voicing: 'Tune over left hand', fingering: 'Fingers' };
  const SIGNS = { good: '✓', close: '~', off: '→', unsure: '?', none: '·' };
  const SIGN_WORDS = { good: 'Good', close: 'Nearly', off: 'Work on this', unsure: 'Not sure', none: 'Not checked' };
  const DEMOS = [
    ['Plays it well', []], ['Loud and quiet sound the same', ['flat-dynamics']], ['Left hand too loud', ['left-too-loud']],
    ['Short notes held too long', ['staccato-too-long']], ['Gaps in smooth notes', ['legato-gaps']], ['Uneven beat', ['uneven-rhythm']],
    ['Speeds up', ['rushing']], ['Misses notes', ['missed-notes']], ['Goes back over a part', ['restart']],
  ];

  let score = null;
  let pieceId = null;
  let anchor = null;          // first bar tapped, waiting for the second
  let recording = null;       // { stop, cancel } while a take is running
  let busy = false;
  let last = null;            // the latest take, for listening back
  let player = null;
  let camera = null;
  let opening = 0;

  function el(tag, props, ...kids) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  }
  const say = (text) => { if ($('status').textContent !== text) $('status').textContent = text; };
  const problem = (text) => { $('message').textContent = text || ''; };
  const input = () => document.querySelector('input[name=input]:checked').value;
  const hand = () => document.querySelector('input[name=hand]:checked').value;
  const setHand = (value) => { document.querySelector(`input[name=hand][value=${value}]`).checked = true; };
  const part = () => section(score, { fromBar: Number($('from').value), toBar: Number($('to').value), hands: hand() });
  const bpm = () => Math.round(score.tempo * Number($('speed').value));
  const bars = (a, b) => (a === b ? `bar ${a}` : `bars ${a} to ${b}`);
  const handWords = { both: '', right: ', right hand', left: ', left hand' };

  // ---- Choosing ----
  function choose({ fromBar, toBar, hands, speed }) {
    $('from').value = Math.min(fromBar, toBar);
    $('to').value = Math.max(fromBar, toBar);
    if (hands) setHand(hands);
    if (speed) {
      const options = [...$('speed').options].map((o) => Number(o.value));
      $('speed').value = options.reduce((a, b) => (Math.abs(b - speed) < Math.abs(a - speed) ? b : a));
    }
    changed();
  }

  function changed() {
    let from = Number($('from').value);
    let to = Number($('to').value);
    if (from > to) { [from, to] = [to, from]; $('from').value = from; $('to').value = to; }
    Play.stop();
    view.showBars(from, to);
    view.mark({});
    view.colorNotes(new Map());
    $('quiz').textContent = '';
    if (!part().notes.length) say('That hand has nothing to play here. Choose more bars.');
    else say('');
  }

  async function open(xml, id, title, credit) {
    const mine = ++opening;
    problem('');
    try {
      const next = parse(xml);
      $('piece').hidden = false;
      await view.load(xml, next);
      if (mine !== opening) return;
      score = next;
      pieceId = id;
      anchor = null;
      $('title').textContent = title || score.title;
      $('about').textContent = credit || [score.composer, score.credit, ...score.warnings].filter(Boolean).join('. ').replace(/\.\./g, '.');
      for (const which of ['from', 'to']) $(which).replaceChildren(...score.bars.map((b) => el('option', { value: b.number, textContent: b.number })));
      setHand('both');
      for (const o of document.querySelectorAll('input[name=hand]')) {
        const none = o.value !== 'both' && !score.notes.some((n) => n.hand === o.value);
        o.dataset.none = String(none);
        o.disabled = none;
      }
      $('speed').replaceChildren(...[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((s) => el('option', { value: s, textContent: s === 1 ? 'Written speed' : `${Math.round(s * 100)}%` })));
      $('speed').value = 0.7;
      $('result').hidden = true;
      $('save').hidden = true;
      choose({ fromBar: 1, toBar: score.bars.length });
      document.querySelectorAll('#pieces button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
      showHistory();
    } catch (error) {
      if (mine === opening) { problem(error.message); if (!score) $('piece').hidden = true; }
    }
  }

  async function openPiece(p) {
    try {
      const reply = await fetch(p.file);
      if (!reply.ok) throw new Error();
      await open(await reply.text(), p.id);
    } catch (e) { problem('That piece couldn\'t be loaded. Check your connection and try again.'); }
  }

  // Picks a short part, more often one that went badly before.
  function testMe() {
    const size = Math.min(score.bars.length, score.bars.length > 8 ? 4 : 2);
    const starts = [];
    for (let b = 1; b + size - 1 <= score.bars.length; b += size) starts.push(b);
    const trouble = history().slice(0, 10).flatMap((h) => h.bars || []);
    const weights = starts.map((s) => 1 + 2 * trouble.filter((b) => b >= s && b < s + size).length);
    let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < starts.length - 1 && (pick -= weights[i]) > 0) i++;
    $('result').hidden = true;
    choose({ fromBar: starts[i], toBar: starts[i] + size - 1, hands: 'both' });
    $('quiz').textContent = `Your test: ${bars(starts[i], starts[i] + size - 1)}. Look it over, then press Play it. Follow every marking you see.`;
  }

  // ---- Playing and recording ----
  function lock(on) {
    document.querySelectorAll('#pieces button, #import, .controls select, .controls button, #hands input, #inputs input, #camera, #demo, #hear, .tip button, #save button, #past button').forEach((n) => { n.disabled = on || n.dataset.none === 'true'; });
    $('sheet').classList.toggle('busy', on);
  }

  function hear() {
    if (player) { player.stop(); return; }
    quiet();
    $('hear').textContent = 'Stop';
    player = Play.playSection(part(), {
      bpm: bpm(), onBeat: (b) => view.cursorAt(b),
      onEnd: () => { player = null; view.cursorAt(null); $('hear').textContent = 'Hear it'; $('replay').textContent = 'Hear mine'; },
    });
  }

  let sound = null;
  function quiet() {
    Play.stop();
    if (sound) { sound.pause(); URL.revokeObjectURL(sound.src); sound = null; $('replay').textContent = 'Hear mine'; }
  }
  function replay() {
    if (sound || player) { quiet(); return; }
    if (!last) return;
    $('replay').textContent = 'Stop';
    if (last.pcm) {
      sound = new Audio(URL.createObjectURL(wav(last)));
      sound.onended = quiet;
      sound.play().catch(() => { quiet(); problem('The take couldn\'t be played.'); });
    } else player = Play.playNotes(last.performance.notes, { onEnd: () => { player = null; $('replay').textContent = 'Hear mine'; } });
  }

  function meter(peak) {
    const level = Math.max(0, Math.min(1, (20 * Math.log10(peak + 1e-6) + 60) / 60));
    $('level').style.transform = `scaleX(${level})`;
  }

  // Opens whichever input was chosen. Its stop() gives the finished take.
  async function openInput(kind, ended) {
    if (kind === 'midi') {
      const { inputs } = await Midi.connect(showMidi);
      if (!inputs.length) throw new Error('No USB piano was found. Plug it in, turn it on and try again.');
      return { begin() { this.rec = Midi.start(); }, peak: () => 0, stop: async () => ({ performance: null, rec: null }), kind };
    }
    say('Getting the microphone ready…');
    const loading = Listen.load(VENDOR);
    const rec = await startRecording(ended);
    loading.catch(() => {});
    return { kind, mic: rec, loading, begin() { this.cut = rec.seconds(); }, peak: () => rec.peak };
  }

  async function begin() {
    if (busy) return;
    const now = part();
    if (!now.notes.length) return;
    quiet();
    problem('');
    view.mark({});
    view.colorNotes(new Map());
    if (input() === 'demo') { demo(now); return; }
    if ($('camera').checked && !(camera && camera.calibration)) { problem('Line up the camera first and press Use this view, or turn the camera off.'); return; }
    busy = true;
    lock(true);
    Play.wake();
    $('record').disabled = true;
    let source = null;
    let watcher = null;
    let count = null;
    try {
      source = await openInput(input(), () => { problem('The microphone stopped by itself, so the take ended early.'); if (recording) recording.stop(); });
      const frames = [];
      if ($('camera').checked) watcher = Hands.watch(camera.video, (f) => frames.push(f));
      $('record').textContent = 'Stop';
      $('record').classList.add('on');
      $('record').disabled = false;
      const beats = Math.max(2, Math.round(score.meter.beats));
      count = Play.countIn({ bpm: bpm() * (score.meter.unit / 4), beats, onBeat: (n) => say(`Get ready: ${n} of ${beats}`) });
      let stopNow;
      const stopped = new Promise((resolve) => { stopNow = resolve; });
      recording = { stop: () => { count.stop(); stopNow(); } };
      const started = await count.finished;
      if (started) {
        source.begin();
        const from = performance.now();
        const tick = () => {
          if (!recording) { meter(0); return; }
          const seconds = Math.floor((performance.now() - from) / 1000);
          say(`Playing: ${seconds} ${seconds === 1 ? 'second' : 'seconds'}. Press Stop when you finish.`);
          meter(source.peak());
          if (seconds >= MAX_SECONDS) stopNow();
          requestAnimationFrame(tick);
        };
        tick();
        await stopped;
      }
      recording = null;
      $('record').disabled = true;
      if (watcher) watcher.stop();
      watcher = null;
      const take = await finish(source, started, now);
      source = null;
      if (!started) say('Stopped before the start.');
      else {
        const fingers = frames.length ? Hands.fingersFor(frames, camera.calibration, take.performance.notes, take.performance.startedAt) : null;
        show(now, take, fingers);
      }
    } catch (error) {
      say('');
      problem(error.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this page in your browser settings, then try again.'
        : error.name === 'NotFoundError' ? 'No microphone was found.' : error.message);
      if (source && source.mic) source.mic.stop().catch(() => {});
    }
    recording = null;
    if (watcher) watcher.stop();
    $('record').classList.remove('on');
    $('record').textContent = 'Play it';
    $('record').disabled = false;
    lock(false);
    busy = false;
  }

  async function finish(source, started, now) {
    if (source.kind === 'midi') return started ? { performance: source.rec.stop() } : null;
    const { samples, sampleRate } = await source.mic.stop();
    if (!started) return null;
    say('Listening back. The first time takes a little longer…');
    const heard = samples.slice(Math.floor(source.cut * sampleRate));
    await source.loading;
    const result = await Listen.transcribe(heard, sampleRate, {
      expected: [...new Set(now.notes.map((n) => n.midi))],
      onProgress: (p) => say(`Listening back: ${Math.round(p * 100)}%`),
    });
    result.startedAt = source.mic.startedAt + source.cut * 1000;
    return { performance: result, pcm: Int16Array.from(heard, (x) => Math.max(-1, Math.min(1, x)) * 32767), sampleRate, autoVolume: source.mic.autoVolume };
  }

  function demo(now) {
    const [, problems] = DEMOS[$('demo').value];
    show(now, { performance: perform(now, { bpm: bpm(), problems, seed: 1 + Math.floor(Math.random() * 1e6) }) }, null);
  }

  // ---- Results ----
  function show(now, take, fingers) {
    last = take;
    const report = assess(now, take.performance, { fingers });
    Object.assign(take, { report, fingers, time: new Date(), piece: pieceId, title: score.title, bpm: bpm(), part: { fromBar: now.fromBar, toBar: now.toBar, hands: now.hands } });
    // Takes the coach couldn't follow can be saved too. They're the most useful for fixing it.
    $('save').hidden = take.performance.source === 'demo';
    $('note').value = '';
    $('copied').hidden = true;
    say('');
    problem((take.performance.warnings || []).join(' '));
    if (take.performance.source !== 'demo') {
      const tried = { time: take.time.getTime(), part: `${bars(now.fromBar, now.toBar)}${handWords[now.hands]}`, text: takeText() };
      remember({ ...tried, tip: report.ok ? report.tip.title : 'Couldn\'t follow this one', bars: report.ok ? report.tip.bars : [] });
    }
    if (!report.ok) {
      $('result').hidden = true;
      problem([...(take.performance.warnings || []), report.reason].join(' '));
      return;
    }
    const { tip, skills } = report;
    $('tip-title').textContent = tip.title;
    $('tip-text').textContent = tip.text + (tip.bars.length && tip.bars.length <= 4 ? ` Look at ${tip.bars.length === 1 ? 'bar' : 'bars'} ${tip.bars.join(', ')}.` : '');
    $('tip-exercise').textContent = tip.exercise;
    const s = tip.suggest;
    $('practice').textContent = `Practice ${bars(s.fromBar, s.toBar)}${handWords[s.hands]}`;
    $('practice').onclick = () => { choose(s); $('sheet').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    $('skills').replaceChildren(...Object.entries(SKILLS).map(([key, name]) => {
      const { result, text } = skills[key];
      // While the notes are still being learned, markings are only reminders.
      const early = report.stage === 'notes' && !['notes', 'rhythm', 'fingering'].includes(key) && result !== 'none';
      return el('li', { className: early ? 'none' : result }, el('i', { textContent: early ? '·' : SIGNS[result], ariaLabel: early ? 'Later' : SIGN_WORDS[result], role: 'img' }),
        el('span', {}, el('b', { textContent: name }), early ? 'Comes next, once the notes and beat are settled' : text));
    }));
    const slower = report.tempo.bpm < score.tempo * 0.9 ? ', slower than written, which is fine for practice' : '';
    $('depth').replaceChildren(
      el('p', { textContent: `You played at about ${report.tempo.bpm} beats a minute${slower}.` }),
      ...Object.entries(SKILLS).filter(([key]) => skills[key].detail.length).map(([key, name]) =>
        el('div', {}, el('h3', { textContent: name }), el('ul', {}, ...skills[key].detail.map((d) => el('li', { textContent: d }))))));
    view.showBars(now.fromBar, now.toBar);
    // Marking nearly everything would point at nothing, so a wide problem marks the part to practice.
    const few = tip.bars.length <= 4 ? tip.bars : now.bars.map((b) => b.number).filter((b) => b >= s.fromBar && b <= s.toBar);
    view.mark(Object.fromEntries(few.map((b) => [b, 'look'])));
    view.colorNotes(new Map(report.notes.filter((n) => n.status !== 'right' && !n.skipped).map((n) => [n.id, '#c43031'])));
    $('result').hidden = false;
    $('result').focus({ preventScroll: true });
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // How strong the recording was, in dB below the loudest a file can hold.
  function levels(pcm, sampleRate) {
    const size = Math.round(sampleRate / 20);
    const db = (x) => Math.round(20 * Math.log10(x / 32768 + 1e-6));
    const frames = [];
    let peak = 0;
    for (let i = 0; i + size <= pcm.length; i += size) {
      let sum = 0;
      for (let j = i; j < i + size; j++) { sum += pcm[j] * pcm[j]; peak = Math.max(peak, Math.abs(pcm[j])); }
      frames.push(Math.sqrt(sum / size));
    }
    if (!frames.length) return 'too short to measure';
    frames.sort((a, b) => a - b);
    const at = (share) => db(frames[Math.floor(share * (frames.length - 1))]);
    return `peak ${db(peak)} dB, loud parts ${at(0.95)} dB, quietest parts ${at(0.05)} dB`;
  }

  // The take in short lines, to paste into a message. The note is added when it's copied.
  function takeText() {
    const { pcm, sampleRate, autoVolume, performance: heard, report, time, title, bpm: speed, part: p } = last;
    const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const lines = ['Piano coach take', `${title}, ${bars(p.fromBar, p.toBar)}, ${p.hands === 'both' ? 'hands as written' : `${p.hands} hand`}, set to ${speed} beats a minute`,
      `${time.toISOString()}, ${navigator.userAgent}`,
      pcm ? `Microphone: ${levels(pcm, sampleRate)}, ${sampleRate} Hz, automatic volume ${autoVolume === undefined ? 'unknown' : autoVolume ? 'on' : 'off'}` : 'USB piano',
      ...(heard.warnings || []).map((w) => `Warning: ${w}`)];
    if (report.ok) {
      lines.push(`Tip: ${report.tip.title}${report.tip.bars.length ? ` (bars ${report.tip.bars.join(', ')})` : ''}`, `Played at ${report.tempo.bpm} beats a minute`);
      for (const [k, name] of Object.entries(SKILLS)) lines.push(`${name}: ${SIGN_WORDS[report.skills[k].result]}. ${[`${report.skills[k].text}.`, ...report.skills[k].detail].join(' ')}`);
    } else lines.push(`Not followed: ${report.reason}`);
    lines.push(`Heard ${heard.notes.length} notes (name@start length loudness, ? means unsure, ~ means the length is unsure):`,
      heard.notes.map((n) => `${NAMES[n.midi % 12]}${Math.floor(n.midi / 12) - 1}@${n.start.toFixed(2)} ${(n.end - n.start).toFixed(2)}s${n.endSure === false ? '~' : ''} ${Math.round(n.loudness)}dB${n.sure === false || n.sure < 0.5 ? '?' : ''}`).join(' | '));
    return lines.join('\n');
  }

  const withNote = (text, note) => text.replace('\n', `\nNote: ${(note || '').trim() || 'none'}\n`);

  async function copyText(text, button) {
    const label = button.textContent;
    try {
      await navigator.clipboard.writeText(text);
      $('copied').hidden = true;
      button.textContent = 'Copied';
      button.disabled = true;
      setTimeout(() => { button.textContent = label; button.disabled = false; }, 1500);
    } catch (e) {
      // Some browsers block copying, so show the text to copy by hand.
      button.closest('section').append($('copied'));
      $('copied').value = text;
      $('copied').hidden = false;
      $('copied').select();
    }
  }

  // A sound file, and a text file with everything the coach worked out from it.
  // It's .txt because phones refuse to share .json files.
  async function saveTake() {
    const { pcm, sampleRate, autoVolume, performance: heard, report, fingers, time, piece, title, bpm: speed, part: played } = last;
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}-${pad(time.getHours())}${pad(time.getMinutes())}${pad(time.getSeconds())}`;
    const name = `${piece.replace(/^own:/, '').replace(/[^\w-]+/g, '-')}-bars-${played.fromBar}-${played.toBar}-${stamp}`;
    const facts = { format: 1, note: $('note').value.trim(), time: time.toISOString(), piece, title, part: played, bpm: speed, sampleRate, autoVolume, browser: navigator.userAgent, heard, fingers, report };
    const files = [new File([JSON.stringify(facts, null, 1)], `${name}.txt`, { type: 'text/plain' })];
    if (pcm) files.unshift(new File([wav(last)], `${name}.wav`, { type: 'audio/wav' }));
    try { await shareFiles(files); } catch (e) { problem('The take couldn\'t be saved. Try again.'); }
  }

  // ---- Past tries, kept on this device ----
  const key = () => `piano-coach:${pieceId}`;
  function history() {
    try { const list = JSON.parse(localStorage.getItem(key())); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }
  function keep(list) {
    try { localStorage.setItem(key(), JSON.stringify(list)); } catch (e) { /* storage is off */ }
    showHistory();
  }
  const remember = (entry) => keep([entry, ...history()].slice(0, 30));
  // The note is typed after the take, so it's added to the kept one as it changes.
  function noteChanged() {
    if (last && last.time) keep(history().map((h) => (h.time === last.time.getTime() ? { ...h, note: $('note').value } : h)));
  }
  function showHistory() {
    const list = history().slice(0, 10);
    $('past').hidden = !list.length;
    $('history').replaceChildren(...list.map((h) => el('li', {}, el('b', { textContent: h.tip }), el('span', { className: 'muted', textContent: `${h.part}, ${new Date(h.time).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${h.note ? `. ${h.note}` : ''}` }),
      ...(h.text ? [el('button', { type: 'button', textContent: 'Copy', ariaLabel: `Copy ${h.tip}, ${h.part}`, onclick: (e) => copyText(withNote(h.text, h.note), e.currentTarget) })] : []))));
    const texts = list.filter((h) => h.text);
    $('copy-all').hidden = texts.length < 2;
    $('copy-all').textContent = `Copy all ${texts.length} as text`;
    // Oldest first, in the order they were played.
    $('copy-all').onclick = () => copyText(texts.map((h) => withNote(h.text, h.note)).reverse().join('\n\n'), $('copy-all'));
  }

  // ---- Inputs ----
  function showMidi({ inputs = [] } = {}) { $('midi-state').textContent = inputs.length ? 'connected' : 'not found'; }
  async function inputChanged() {
    $('demo-row').hidden = input() !== 'demo';
    problem('');
    if (input() === 'midi') {
      if (!Midi.supported()) { problem('This browser can\'t use a USB piano. Try Chrome or Edge on a computer, or use the microphone.'); return; }
      try { showMidi(await Midi.connect(showMidi)); } catch (e) { problem(e.message); }
    }
  }
  async function cameraChanged() {
    if (!$('camera').checked) { if (camera) camera.close(); camera = null; return; }
    camera = window.PianoCameraSetup.create($('camera-panel'), {
      onReady: () => say('The camera is ready. Keep it still while you play.'),
      onProblem: (text) => { problem(text); $('camera').checked = false; if (camera) camera.close(); camera = null; },
    });
    await camera.open();
  }

  // ---- Page ----
  $('pieces').append(...PIECES.map((p) => {
    const b = el('button', { type: 'button', onclick: () => openPiece(p) },
      el('b', { textContent: p.title }), el('span', { className: 'muted', textContent: `${p.composer} · ${p.level} · ${p.bars} bars` }),
      el('span', { className: 'muted', textContent: `Practices ${p.skills.join(', ')}` }));
    b.dataset.id = p.id;
    return b;
  }));
  $('demo').append(...DEMOS.map(([name], i) => el('option', { value: i, textContent: name })));
  $('import').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8e6) { problem('This file is too big for the coach.'); return; }
    // Imported songs stay private to this device, so they get their own history.
    open(await file.text(), `own:${file.name}`);
  };
  for (const id of ['from', 'to', 'hands', 'speed']) $(id).onchange = changed;
  $('whole').onclick = () => choose({ fromBar: 1, toBar: score.bars.length });
  $('test').onclick = testMe;
  $('hear').onclick = hear;
  $('record').onclick = () => { if (recording) recording.stop(); else begin(); };
  $('again').onclick = () => { $('result').hidden = true; view.mark({}); view.colorNotes(new Map()); $('sheet').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('replay').onclick = replay;
  $('save-take').onclick = saveTake;
  $('copy-take').onclick = () => copyText(withNote(takeText(), $('note').value), $('copy-take'));
  $('note').oninput = noteChanged;
  $('camera').onchange = cameraChanged;
  document.querySelectorAll('input[name=input]').forEach((i) => { i.onchange = inputChanged; });
  view.onBarClick((bar, shift) => {
    if (anchor === null && !shift) { anchor = bar; choose({ fromBar: bar, toBar: bar }); }
    else { choose({ fromBar: anchor ?? Number($('from').value), toBar: bar }); anchor = null; }
  });
  Play.baseUrl = VENDOR;
  Play.onProblem = problem;
  Play.load(VENDOR).catch(() => {});
  openPiece(PIECES[0]);
})();
