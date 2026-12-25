// The mic test page: records takes, saves them on this device and draws the results.
(function () {
  'use strict';
  const { VERSION, analyze, compare } = window.PianoAnalysis;
  const { TUNE, match, makeMarks, loudnessRange, checkProblem, judge, feedback } = window.PianoTune;
  const Sheet = window.PianoSheet;
  const $ = (id) => document.getElementById(id);
  const MAX_SECONDS = 60;

  const STYLES = {
    normal: 'Normal', short: 'Short, bouncy', smooth: 'Smooth',
    quiet: 'All quiet', loud: 'All loud', growing: 'Getting louder', marked: 'Marked tune',
  };
  const VIEWS = {
    marked: ['quiet', 'loud', 'marked'],
    styles: ['normal', 'short', 'smooth', 'quiet', 'loud', 'growing'],
  };
  const CHECK_LASTS = 3 * 60 * 60 * 1000;   // the phone has probably moved after this
  const percent = (x) => `${Math.round(x * 100)}%`;
  const signedDb = (x) => `${x > 0 ? '+' : ''}${x.toFixed(1)} dB`;

  // minimum: the smallest gap between styles that counts as a real difference.
  const CHECKS = [
    { title: 'Short or smooth?', axis: 'How much of each note is filled with sound', low: 'short', high: 'smooth',
      rows: ['short', 'normal', 'smooth'], value: (s) => s.length, minimum: 0.15, format: percent, range: () => [0, 1] },
    { title: 'Quiet or loud?', axis: 'Loudness, in dB above your quietest take', low: 'quiet', high: 'loud',
      rows: ['quiet', 'normal', 'loud'], value: (s) => s.loudness, minimum: 3, format: (x) => `${x.toFixed(1)} dB`, fromLowest: true,
      range: (v) => [0, Math.max(10, ...v)] },
    { title: 'Getting louder?', axis: 'Change in loudness from first note to last', low: 'normal', high: 'growing',
      rows: ['normal', 'growing'], value: (s) => s.growth, minimum: 3, format: signedDb,
      range: (v) => [Math.min(-5, ...v), Math.max(10, ...v)] },
  ];

  let takes = [];
  let shownId = null;
  let view = 'marked';
  let marks = null;
  let recorder = null;
  let starting = false;

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null));
    return node;
  }
  function svg(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const say = (text) => { $('status').textContent = text; };
  const problem = (text) => { $('message').textContent = text; };

  // ---- Saving on this device ----
  const store = {
    open() {
      if (!this.db) {
        this.db = new Promise((resolve, reject) => {
          const req = indexedDB.open('piano-mic-test', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('takes', { keyPath: 'id' });
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }
      return this.db;
    },
    async run(mode, action) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('takes', mode);
        const req = action(tx.objectStore('takes'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    },
  };

  // ---- Recording ----
  const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
    process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
  });`;

  async function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser can\'t use the microphone here. Open the https link in Safari.');
    }
    // Made before waiting for permission, because iPhones only allow it right after a tap.
    const context = new (window.AudioContext || window.webkitAudioContext)();
    let stream;
    try {
      // These phone features are meant for calls and would change how loud notes sound.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await context.resume();
      const chunks = [];
      let count = 0;
      const receive = (chunk) => {
        chunks.push(chunk);
        count += chunk.length;
        let peak = 0;
        for (let i = 0; i < chunk.length; i++) peak = Math.max(peak, Math.abs(chunk[i]));
        rec.peak = Math.max(peak, rec.peak * 0.97);
      };
      const source = context.createMediaStreamSource(stream);
      let tap;
      if (context.audioWorklet) {
        const url = URL.createObjectURL(new Blob([TAP], { type: 'application/javascript' }));
        await context.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        tap = new AudioWorkletNode(context, 'tap');
        tap.port.onmessage = (e) => receive(e.data);
      } else {
        tap = context.createScriptProcessor(4096, 1, 1);
        tap.onaudioprocess = (e) => receive(e.inputBuffer.getChannelData(0).slice());
      }
      const mute = context.createGain();
      mute.gain.value = 0;
      const track = stream.getAudioTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};
      const rec = {
        peak: 0,
        autoVolume: settings.autoGainControl,
        seconds: () => count / context.sampleRate,
        async stop() {
          track.onended = null;
          source.disconnect();
          stream.getTracks().forEach((t) => t.stop());
          const samples = new Float32Array(count);
          let at = 0;
          for (const c of chunks.splice(0)) {
            if (at + c.length > samples.length) break;
            samples.set(c, at);
            at += c.length;
          }
          const sampleRate = context.sampleRate;
          await context.close();
          return { samples, sampleRate };
        },
      };
      track.onended = () => { problem('The phone stopped the microphone, so the take ended early.'); finish(); };
      source.connect(tap);
      tap.connect(mute).connect(context.destination);
      return rec;
    } catch (error) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      context.close();
      throw error;
    }
  }

  const chosenStyle = () => document.querySelector('input[name=style]:checked').value;
  const choose = (style) => { document.querySelector(`input[value=${style}]`).checked = true; };

  function lockStyles(locked) {
    document.querySelectorAll('input[name=style], #new-marks, #changing, .tabs button, #list button').forEach((i) => { i.disabled = locked; });
  }

  async function begin() {
    problem('');
    starting = true;
    $('record').disabled = true;
    lockStyles(true);
    say('Waiting for the microphone…');
    try {
      recorder = await startRecording();
      recorder.style = chosenStyle();
      $('record').textContent = 'Stop';
      $('record').classList.add('on');
      tick();
    } catch (error) {
      lockStyles(false);
      say('Not recording.');
      problem(error.name === 'NotAllowedError'
        ? 'The microphone is blocked. Allow it for this page in your browser settings, then try again.'
        : error.name === 'NotFoundError' ? 'No microphone was found.' : error.message);
    }
    starting = false;
    $('record').disabled = false;
  }

  function tick() {
    if (!recorder) { $('level').style.transform = 'scaleX(0)'; return; }
    const level = Math.max(0, Math.min(1, (20 * Math.log10(recorder.peak + 1e-6) + 60) / 60));
    $('level').style.transform = `scaleX(${level})`;
    const text = `Recording: ${STYLES[recorder.style]}, ${Math.floor(recorder.seconds())} seconds`;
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
    say('Working out the notes…');
    try {
      const { samples, sampleRate } = await rec.stop();
      if (samples.length < sampleRate) throw new Error('That take was too short. Record at least a second.');
      await new Promise((r) => setTimeout(r, 30));   // let the screen update first
      const pcm = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
      const take = {
        id: Date.now(), style: rec.style, sampleRate, pcm, autoVolume: rec.autoVolume,
        version: VERSION, result: analyze(samples, sampleRate),
      };
      if (take.style === 'marked') take.marks = marks;
      take.matched = match(take.result);
      takes.push(take);
      shownId = take.id;
      say('Saved on this phone.');
      // Move on to the next step once this one worked.
      if (view === 'marked' && take.matched) chooseStep();
      render();
      try {
        await store.run('readwrite', (s) => s.put(take));
      } catch (error) {
        say('');
        problem('This take couldn\'t be saved, so it will be lost when you close the page.');
      }
    } catch (error) {
      say('');
      problem(error.message);
    }
    lockStyles(false);
    $('record').disabled = false;
  }

  // ---- Sound files ----
  function wav(take) {
    const head = new DataView(new ArrayBuffer(44));
    const text = (at, s) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
    const bytes = take.pcm.length * 2;
    text(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
    head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
    head.setUint32(24, take.sampleRate, true); head.setUint32(28, take.sampleRate * 2, true);
    head.setUint16(32, 2, true); head.setUint16(34, 16, true);
    text(36, 'data'); head.setUint32(40, bytes, true);
    return new Blob([head, take.pcm], { type: 'audio/wav' });
  }

  let player = null;
  function listen(take) {
    if (player) { player.pause(); URL.revokeObjectURL(player.src); }
    player = new Audio(URL.createObjectURL(wav(take)));
    player.play().catch(() => problem('The take couldn\'t be played.'));
  }

  async function saveFile(take) {
    const file = new File([wav(take)], `${take.style}-${take.id}.wav`, { type: 'audio/wav' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const link = el('a', { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  // ---- Charts ----
  function takeChart(result, readout) {
    const W = 340, H = 190, left = 30, right = 8, top = 10, base = 130, strip = 146;
    const { curve, notes, noiseDb } = result;
    const first = notes.length ? Math.max(0, notes[0].start - 0.3) : 0;
    const last = notes.length ? Math.min(result.seconds, notes[notes.length - 1].end + 0.4) : result.seconds;
    const x = (t) => left + ((t - first) / (last - first)) * (W - left - right);
    const above = curve.db.map((d) => Math.max(0, d - noiseDb));
    const ceiling = Math.max(20, Math.ceil(above.reduce((a, b) => Math.max(a, b), 0) / 20) * 20);
    const y = (d) => base - (d / ceiling) * (base - top);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Loudness over time, with each note heard. The same numbers are in the table below.' });
    for (let d = 0; d <= ceiling; d += 20) {
      chart.append(svg('line', { x1: left, x2: W - right, y1: y(d), y2: y(d), class: d ? 'grid' : 'axis' }));
      chart.append(svg('text', { x: left - 5, y: y(d) + 4, 'text-anchor': 'end' }, d));
    }
    let path = '';
    above.forEach((d, i) => {
      const t = i * curve.step;
      if (t >= first && t <= last) path += `${path ? 'L' : 'M'}${x(t).toFixed(1)} ${y(d).toFixed(1)}`;
    });
    if (path) {
      chart.append(svg('path', { d: `${path}L${x(last)} ${base}L${x(first)} ${base}Z`, class: 'area' }));
      chart.append(svg('path', { d: path, class: 'line' }));
    }
    let lastLabel = -99;
    notes.forEach((n) => {
      chart.append(svg('rect', { x: x(n.start), y: strip, width: Math.max(2, x(n.end) - x(n.start) - 1.5), height: 12, rx: 2, class: 'bar' }));
      if (x(n.start) - lastLabel > 20) {
        chart.append(svg('text', { x: x(n.start), y: strip + 28, class: 'name' }, n.name));
        lastLabel = x(n.start);
      }
    });
    const cursor = svg('line', { y1: top, y2: strip + 12, class: 'cursor', visibility: 'hidden' });
    chart.append(cursor);
    const hint = notes.length ? 'Touch the chart to see one note.' : '';
    readout.textContent = hint;
    const show = (event) => {
      if (!notes.length) return;
      const box = chart.getBoundingClientRect();
      const at = ((event.clientX - box.left) / box.width) * W;
      let i = 0;
      notes.forEach((n, k) => { if (x(n.start) <= at) i = k; });
      const n = notes[i];
      cursor.setAttribute('x1', x(n.start)); cursor.setAttribute('x2', x(n.start));
      cursor.setAttribute('visibility', 'visible');
      readout.textContent = `Note ${i + 1}, ${n.name}: ${(n.loudness - noiseDb).toFixed(0)} dB above the room` +
        (n.length === null ? '' : `, ${percent(n.length)} filled`);
    };
    chart.addEventListener('pointermove', show);
    chart.addEventListener('pointerdown', show);
    return chart;
  }

  function dotChart(check, rows) {
    const W = 340, left = 104, right = 22, rowH = 30, top = 4;
    const H = top + rows.length * rowH + 22;
    const [lo, hi] = check.range(rows.flatMap((r) => r.values));
    const x = (v) => left + ((v - lo) / (hi - lo)) * (W - left - right);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${check.axis}. ` +
      rows.map((r) => `${STYLES[r.style]}: ${r.values.map(check.format).join(', ') || 'no takes'}`).join('. ') });
    const step = check.format === percent ? 0.25 : hi - lo > 30 ? 10 : 5;
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      chart.append(svg('line', { x1: x(v), x2: x(v), y1: top, y2: H - 20, class: v === 0 ? 'axis' : 'grid' }));
      chart.append(svg('text', { x: x(v), y: H - 5, 'text-anchor': 'middle' }, check.format === percent ? percent(v) : v));
    }
    rows.forEach((r, i) => {
      const cy = top + rowH * (i + 0.5);
      chart.append(svg('text', { x: 0, y: cy + 4, class: 'name' }, STYLES[r.style]));
      r.values.forEach((v) => {
        const dot = svg('circle', { cx: x(v), cy, r: 6, class: 'dot' });
        dot.append(svg('title', {}, `${STYLES[r.style]}: ${check.format(v)}`));
        chart.append(dot);
      });
    });
    return chart;
  }

  // ---- Page sections ----
  // Takes where the tune wasn't recognised would only confuse the results.
  const usable = () => takes.filter((t) => t.matched);

  // Why a quiet or loud take can't be used as a loudness check, if it can't.
  const badCheck = (t) => ((t.style === 'quiet' || t.style === 'loud') && t.matched ? checkProblem(t.matched) : null);

  // The take of a style nearest to a given time, if it is recent enough to count.
  function latest(style, time = Date.now()) {
    const away = (t) => Math.abs(time - t.id);
    return usable().filter((t) => t.style === style && !badCheck(t) && away(t) < CHECK_LASTS).sort((a, b) => away(a) - away(b))[0];
  }
  const chooseStep = () => choose(!latest('quiet') ? 'quiet' : !latest('loud') ? 'loud' : 'marked');
  function rangeFor(time) {
    const quiet = latest('quiet', time);
    const loud = latest('loud', time);
    return quiet && loud ? loudnessRange(quiet.matched, loud.matched) : null;
  }

  function evaluate(check) {
    const of = (style) => usable().filter((t) => t.style === style).map((t) => check.value(t.matched.summary));
    const verdict = compare(of(check.low), of(check.high), check.minimum);
    const rows = check.rows.map((style) => ({ style, values: of(style) }));
    if (check.fromLowest) {
      const lowest = Math.min(...rows.flatMap((r) => r.values));
      rows.forEach((r) => { r.values = r.values.map((v) => v - lowest); });
    }
    return { verdict, rows };
  }

  function renderChecks() {
    $('checks').replaceChildren(...CHECKS.map((check) => {
      const { verdict, rows } = evaluate(check);
      const gap = check.format(verdict.difference || 0).replace('+', '').replace('%', ' points');
      const label = {
        clear: `✓ Clearly different (${gap} apart)`,
        unclear: '✕ Not clearly different',
        'need-more': `Needs 2 takes each of “${STYLES[check.low]}” and “${STYLES[check.high]}”`,
      }[verdict.result];
      const card = el('div', { className: 'card stack' },
        el('h3', { textContent: check.title }),
        el('p', { className: verdict.result === 'need-more' ? 'muted' : `verdict ${verdict.result}`, textContent: label }));
      if (rows.some((r) => r.values.length)) {
        card.append(el('p', { className: 'muted', textContent: `${check.axis}. One dot per take.` }), dotChart(check, rows));
      }
      return card;
    }));
  }

  function renderTake() {
    const take = takes.find((t) => t.id === shownId);
    $('latest').hidden = !take;
    if (!take) return;
    const { result, matched } = take;
    const s = matched ? matched.summary : result.summary;
    const fact = (name, value) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value }));
    const readout = el('p', { className: 'muted readout' });
    // Once the tune is recognised, show its notes and leave out the extra sounds.
    const notes = matched
      ? matched.notes.filter(Boolean).map((n) => ({ ...n, name: Sheet.NAMES[n.midi] + (n.wrong ? '?' : '') }))
      : result.notes;
    const rows = notes.map((n, i) => el('tr', {}, ...[
      `${i + 1}. ${n.name}`, `${n.start.toFixed(2)} s`, `${(n.loudness - result.noiseDb).toFixed(0)} dB`,
      n.length === null ? 'last note' : percent(n.length),
    ].map((textContent) => el('td', { textContent }))));
    const measurements = [
      el('p', { className: 'muted', textContent: 'Loudness in dB above the room noise. Bars show when each note was sounding.' +
        (matched && matched.extra ? ` Ignored ${matched.extra} other sound${matched.extra > 1 ? 's' : ''}.` : '') }),
      takeChart({ ...result, notes }, readout), readout,
      el('details', {}, el('summary', { textContent: 'Every note' }),
        el('table', {}, el('thead', {}, el('tr', {}, ...['Note', 'Start', 'Loudness', 'Filled'].map((textContent) => el('th', { textContent })))),
          el('tbody', {}, ...rows))),
    ];
    const marked = matched && take.marks;
    $('take').replaceChildren(
      el('h3', { textContent: STYLES[take.style] }),
      ...(matched ? [] : [el('p', { textContent: '⚠ This didn\'t sound like the whole tune, so it isn\'t counted. Try again.' })]),
      ...(badCheck(take) ? [el('p', { textContent: `⚠ This can't be used as your “${STYLES[take.style]}” take, because ${badCheck(take)}. Play the whole tune at one level and try again.` })] : []),
      ...result.warnings.map((w) => el('p', { textContent: `⚠ ${w}` })),
      ...(marked ? markedResult(take) : []),
      take.marks ? '' : el('dl', { className: 'facts' },
        fact('Tune notes', matched ? `${matched.found} of ${TUNE.length}` : 'n/a'),
        fact('Filled', s.length === null ? 'n/a' : percent(s.length)),
        fact('First to last', s.growth === null ? 'n/a' : signedDb(s.growth))),
      ...(marked
        ? [el('details', {}, el('summary', { textContent: 'Measurements' }), el('div', { className: 'stack' }, ...measurements))]
        : measurements));
  }

  function markedResult(take) {
    const range = rangeFor(take.id);
    const judged = judge(take.matched, take.marks, range);
    const { bars, contrast } = feedback(judged, take.marks);
    return [
      el('p', { className: 'verdict', textContent: contrastText(range, contrast) }),
      Sheet.draw(take.marks, judged, bars),
      el('ul', { className: 'plain stack' }, ...comments(judged, bars, range).map(([name, text]) =>
        el('li', {}, el('strong', { textContent: `${name}: ` }), text))),
      el('p', { className: 'muted', textContent: '✓ matches the marking, ~ is close, ✕ is clearly different, ? means it couldn\'t tell.' }),
    ];
  }

  function contrastText(range, contrast) {
    if (!range) return 'Record “All quiet” and “All loud” to get loudness results for this take.';
    if (!contrast) return 'It couldn\'t compare your quiet and loud parts.';
    const names = { pp: 'quiet', mf: 'medium', ff: 'loud' };
    const list = (keys) => `${keys.slice(0, -1).map((k) => names[k]).join(', ')} and ${names[keys[keys.length - 1]]}`;
    const problems = [
      ...contrast.swapped.map(([soft, loud]) => `Your ${names[soft]} part sounded louder than your ${names[loud]} part.`),
      ...contrast.alike.map((pair) => `Your ${list(pair)} parts sounded close to each other.`),
    ];
    return problems.length ? problems.join(' ') : `Your ${list(contrast.levels)} parts sounded clearly different.`;
  }

  // One line per bar: missed or wrong notes first, then loudness and touch.
  function comments(judged, bars, range) {
    return bars.map(({ bar, loud, touch }) => {
      const names = (key) => judged.notes.map((n, i) => (n[key] && TUNE[i].bar === bar ? Sheet.NAMES[TUNE[i].midi] : null))
        .filter(Boolean).join(' and ');
      const parts = [];
      if (names('missed')) parts.push(`didn't hear ${names('missed')}`);
      if (names('wrong')) parts.push(`${names('wrong')} sounded like a different note`);
      if (range) parts.push(loud.text);
      parts.push(touch.text);
      return [`Bar ${bar}`, `${parts.join('; ')}.`];
    });
  }

  function renderMusic() {
    $('music').hidden = view !== 'marked';
    $('compare').hidden = view !== 'styles';
    $('tab-marked').setAttribute('aria-pressed', view === 'marked');
    $('tab-styles').setAttribute('aria-pressed', view === 'styles');
    $('sheet').replaceChildren(Sheet.draw(marks));
  }

  function newMarks() {
    marks = makeMarks($('changing').value);
    try { localStorage.setItem('marks', JSON.stringify({ marks, changing: $('changing').value })); } catch (e) { /* not kept */ }
    renderMusic();
  }

  function setView(next) {
    view = next;
    drawStyles();
    if (view === 'marked') chooseStep();
    render();
  }

  function renderList() {
    $('saved').hidden = !takes.length;
    const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick });
    $('list').replaceChildren(...[...takes].reverse().map((take) => {
      const time = new Date(take.id).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return el('details', { className: 'take' },
        el('summary', { textContent: `${STYLES[take.style]}, ${time}, ${take.matched ? `${take.matched.found} of ${TUNE.length} notes` : 'tune not recognised'}` }),
        el('div', { className: 'row', style: 'padding-bottom:12px' },
          button('Show', () => { shownId = take.id; renderTake(); $('latest').scrollIntoView({ behavior: 'smooth' }); }),
          button('Listen', () => listen(take)),
          button('Save file', () => saveFile(take)),
          button('Delete', () => remove(take))));
    }));
  }

  async function remove(take) {
    if (!confirm(`Delete this “${STYLES[take.style]}” take? This can't be undone.`)) return;
    try { await store.run('readwrite', (s) => s.delete(take.id)); } catch (e) { /* it was never saved */ }
    takes = takes.filter((t) => t !== take);
    render();
  }

  function renderStyles() {
    for (const style of VIEWS[view]) {
      const n = usable().filter((t) => t.style === style).length;
      document.querySelector(`input[value=${style}] + span small`).textContent = view === 'styles'
        ? (n >= 2 ? `✓ ${n}` : `${n} of 2`)
        : style === 'marked' ? '' : latest(style) ? '✓' : 'to do';
    }
  }

  function render() { renderMusic(); renderStyles(); renderTake(); renderChecks(); renderList(); }

  function report() {
    const lines = ['Piano mic test', navigator.userAgent, ''];
    for (const check of CHECKS) {
      const { verdict } = evaluate(check);
      lines.push(`${check.title} ${verdict.result}` +
        (verdict.difference === null ? '' : `, apart ${check.format(verdict.difference)}, repeats vary ${check.format(verdict.wobble)}`));
    }
    for (const t of takes) {
      const { notes, noiseDb, warnings } = t.result;
      const s = t.matched ? t.matched.summary : t.result.summary;
      const auto = t.autoVolume === undefined ? 'unknown' : t.autoVolume ? 'on' : 'off';
      lines.push('', `${STYLES[t.style]}: ${notes.length} sounds, ${t.matched ? `${t.matched.found} of ${TUNE.length} tune notes, beat ${t.matched.beat.toFixed(2)} s` : 'tune not recognised'}, room ${noiseDb.toFixed(1)} dB, automatic volume ${auto}`,
        s.loudness === null ? 'loudness n/a' : `loudness ${s.loudness.toFixed(1)} dB, growth ${s.growth === null ? 'n/a' : signedDb(s.growth)}, filled ${s.length === null ? 'n/a' : percent(s.length)}`,
        notes.map((n) => `${n.name}@${n.start.toFixed(2)} ${n.loudness.toFixed(0)}dB ${n.length === null ? '-' : percent(n.length)}`).join(' | '),
        ...warnings);
      if (badCheck(t)) lines.push(`Not used as a loudness check: ${badCheck(t)}`);
      if (t.matched) {
        lines.push('Tune: ' + t.matched.notes.map((n) => (n ? `${Sheet.NAMES[n.midi]}${n.wrong ? '(wrong)' : ''} ${n.loudness.toFixed(0)}dB ${percent(n.length)}` : 'missed')).join(' | '));
        if (t.marks) {
          const range = rangeFor(t.id);
          const j = judge(t.matched, t.marks, range);
          const f = feedback(j, t.marks);
          lines.push(`Feedback: ${contrastText(range, f.contrast)} ` + comments(j, f.bars, range).map((c) => c.join(': ')).join(' '));
          const outcome = (n) => (n.missed ? 'missed' : n.wrong ? 'wrong' : `${n.loud.result}, ${n.touch.result}${n.touch.why ? ` (${n.touch.why})` : ''}`);
          lines.push(`Whole take ${signedDb(j.shift)} from the loudness check`, 'Marked: ' + t.marks.map((m, i) => `${m.loud} ${m.touch} [${outcome(j.notes[i])}]`).join(' | '));
        }
      }
    }
    return lines.join('\n');
  }

  // ---- Start ----
  function drawStyles() {
    document.querySelector('.styles').replaceChildren(...VIEWS[view].map((value, i) => el('label', {},
      el('input', { type: 'radio', name: 'style', value, checked: i === 0 }),
      el('span', {}, (view === 'marked' ? `${i + 1}. ` : '') + STYLES[value], el('small', {})))));
  }
  drawStyles();
  try {
    const kept = JSON.parse(localStorage.getItem('marks'));
    if (kept && kept.marks.length === TUNE.length) { marks = kept.marks; $('changing').value = kept.changing; }
  } catch (e) { /* start with new ones */ }
  if (!marks) newMarks();
  $('new-marks').onclick = newMarks;
  $('changing').onchange = newMarks;
  $('tab-marked').onclick = () => setView('marked');
  $('tab-styles').onclick = () => setView('styles');
  $('record').onclick = () => { if (recorder) finish(); else if (!starting) begin(); };
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(report());
      $('copy').textContent = 'Copied';
      setTimeout(() => { $('copy').textContent = 'Copy results as text'; }, 2000);
    } catch (e) { problem('Copying was blocked by the browser.'); }
  };

  render();
  store.run('readonly', (s) => s.getAll()).then((saved) => {
    for (const t of saved) {
      if (t.version !== VERSION) {
        t.result = analyze(Float32Array.from(t.pcm, (v) => v / 32767), t.sampleRate);
        t.version = VERSION;
      }
      t.matched = match(t.result);
    }
    takes = saved.concat(takes);
    $('how').open = !takes.length;
    if (recorder || starting) render(); else setView(view);
  }).catch(() => problem('This browser can\'t save takes, so they will be lost when you close the page.'));
})();
