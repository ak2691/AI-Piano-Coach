// The camera panel: pick a camera, line the grid up with the keys, and see the fingers live.
(function (root) {
  'use strict';

  const LETTERS = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' };
  const CORNERS = [
    ['Low, back', 'Back corner of the lowest key'], ['High, back', 'Back corner of the highest key'],
    ['High, front', 'Front corner of the highest key'], ['Low, front', 'Front corner of the lowest key'],
  ];
  const TIPS = [4, 8, 12, 16, 20];
  const START = {
    corners: [{ x: 0.1, y: 0.3 }, { x: 0.9, y: 0.3 }, { x: 0.9, y: 0.7 }, { x: 0.1, y: 0.7 }], lowMidi: 48, highMidi: 72,
  };
  const STORE = 'piano-coach-camera:';
  const MIN_KEYS = 7; // semitones between the end keys

  function problemText(error) {
    const name = error && error.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'The camera is blocked. Allow it in your browser settings, then try again.';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Plug one in or use a phone, then try again.';
    if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy. Close other apps that use it, then try again.';
    return 'The camera did not start. Please try again.';
  }

  function create(container, { onReady, onProblem } = {}) {
    const el = (tag, attrs = {}, ...kids) => {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      node.append(...kids);
      return node;
    };
    const saved = (id) => {
      try {
        const c = JSON.parse(localStorage.getItem(STORE + id));
        const white = (m) => Number.isInteger(m) && m >= 21 && m <= 108 && LETTERS[m % 12];
        return c && root.PianoHands.goodCorners(c.corners) && white(c.lowMidi) && white(c.highMidi)
          && c.highMidi - c.lowMidi >= MIN_KEYS ? c : null;
      } catch (_) { return null; }
    };

    const video = el('video', { playsinline: '', muted: '', 'aria-label': 'Camera picture' });
    video.muted = true;
    const canvas = el('canvas', { 'aria-hidden': 'true' });
    const handles = CORNERS.map(([short, long]) => el('button', {
      type: 'button', class: 'camera-corner', 'aria-label': `${long}. Drag it, or move it with the arrow keys.`,
    }, el('span', { 'aria-hidden': 'true' }, short)));
    const stage = el('div', { class: 'camera-stage' }, video, canvas, ...handles);
    const keyList = () => {
      const select = el('select');
      for (let m = 21; m <= 108; m++) {
        if (LETTERS[m % 12]) select.append(el('option', { value: m }, `${LETTERS[m % 12]}${Math.floor(m / 12) - 1}${m === 60 ? ' (middle C)' : ''}`));
      }
      return select;
    };
    const lowest = keyList();
    const highest = keyList();
    const cameras = el('select');
    const cameraField = el('label', { class: 'camera-field' }, 'Camera', cameras);
    const turnRound = el('button', { type: 'button' }, 'Turn grid around');
    const done = el('button', { type: 'button', class: 'camera-done' }, 'Use this view');
    const status = el('p', { class: 'muted camera-status', role: 'status' });
    const controls = el('div', { class: 'stack' },
      el('p', { class: 'muted' }, 'Drag the four corners onto the ends of the keys you can see.'),
      stage,
      el('div', { class: 'camera-fields' },
        el('label', { class: 'camera-field' }, 'Lowest white key', lowest),
        el('label', { class: 'camera-field' }, 'Highest white key', highest), cameraField),
      el('div', { class: 'row' }, turnRound, done));
    const again = el('button', { type: 'button' }, 'Try again');
    const panel = el('section', { class: 'camera-setup stack', 'aria-label': 'Camera' },
      el('p', {}, 'Put the camera above the keys, looking down, so it sees both hands and the whole length of the keys.'),
      status, again, controls);
    controls.hidden = again.hidden = true;

    let turnId = 0; // goes up on open and close, so a slow answer from an old request is ignored
    let stream = null;
    let watcher = null;
    let cameraId = '';
    let state = structuredClone(START);
    let confirmed = null;
    let frame = null;
    let drawing = 0;

    const say = (text) => { if (status.textContent !== text) status.textContent = text; };
    const problem = (text) => { say(text); if (onProblem) onProblem(text); };

    function release() {
      if (watcher) watcher.stop();
      watcher = null;
      if (stream) stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      stream = null;
      video.srcObject = null;
      frame = null;
    }

    function check() {
      const hands = root.PianoHands;
      if (state.highMidi - state.lowMidi < MIN_KEYS) return 'The highest key must be at least five white keys above the lowest.';
      if (!hands.goodCorners(state.corners)) return 'The corners are crossed. Drag each one to its own corner of the keys.';
      return '';
    }

    function changed() {
      // An old answer must not be used with a grid that has since moved.
      confirmed = null;
      const wrong = check();
      done.disabled = !!wrong;
      say(wrong);
      refresh();
    }

    function refresh() {
      lowest.value = state.lowMidi;
      highest.value = state.highMidi;
      handles.forEach((h, i) => {
        const { x, y } = state.corners[i];
        h.style.left = x * 100 + '%';
        h.style.top = y * 100 + '%';
        // Keep the words inside the picture.
        h.dataset.side = x > 0.5 ? 'left' : 'right';
      });
      draw();
    }

    // Many changes can arrive between two screen updates, so draw once for all of them.
    function draw() {
      if (!drawing) drawing = requestAnimationFrame(() => { drawing = 0; paint(); });
    }

    function paint() {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (!w || !h) return;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
      }
      const g = canvas.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.clearRect(0, 0, w, h);
      const color = getComputedStyle(panel).getPropertyValue('--series').trim() || '#257de0';
      const wrong = check();
      const trace = (points) => {
        g.beginPath();
        points.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
        g.closePath();
      };
      // A dark line under a light one shows on any picture.
      const line = (points, thick) => {
        trace(points);
        g.lineWidth = thick + 1.5; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke();
        g.lineWidth = thick; g.strokeStyle = '#fff'; g.stroke();
      };
      if (!wrong) {
        for (const shape of root.PianoHands.keyShapes(state)) {
          trace(shape.points);
          if (shape.black) { g.fillStyle = color; g.globalAlpha = 0.45; g.fill(); g.globalAlpha = 1; }
          line(shape.points, shape.midi === 60 ? 2 : 0.8);
        }
      }
      line(state.corners, 2);
      if (!frame) return;
      g.font = '700 12px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const hand of frame.hands) {
        TIPS.forEach((i, f) => {
          const p = hand.points[i];
          g.beginPath();
          g.arc(p.x * w, p.y * h, 9, 0, Math.PI * 2);
          g.fillStyle = hand.side === 'right' ? '#0b4f9e' : '#8a3a00';
          g.fill();
          g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
          g.fillStyle = '#fff';
          g.fillText(f + 1, p.x * w, p.y * h + 0.5);
        });
      }
    }

    function moveCorner(i, x, y) {
      const keep = (v) => Math.max(0, Math.min(1, v));
      state.corners[i] = { x: keep(x), y: keep(y) };
      changed();
    }

    handles.forEach((h, i) => {
      let grab = null;
      h.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        const box = stage.getBoundingClientRect();
        // Remember where on the handle it was picked up, so it does not jump.
        grab = { dx: state.corners[i].x * box.width + box.left - e.clientX, dy: state.corners[i].y * box.height + box.top - e.clientY };
        h.setPointerCapture(e.pointerId);
      });
      h.addEventListener('pointermove', (e) => {
        if (!grab) return;
        const box = stage.getBoundingClientRect();
        moveCorner(i, (e.clientX + grab.dx - box.left) / box.width, (e.clientY + grab.dy - box.top) / box.height);
      });
      for (const type of ['pointerup', 'pointercancel']) h.addEventListener(type, () => { grab = null; });
      h.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!by) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.03 : 0.004;
        moveCorner(i, state.corners[i].x + by[0] * step, state.corners[i].y + by[1] * step);
      });
    });
    lowest.addEventListener('change', () => { state.lowMidi = Number(lowest.value); changed(); });
    highest.addEventListener('change', () => { state.highMidi = Number(highest.value); changed(); });
    turnRound.addEventListener('click', () => {
      const c = state.corners;
      state.corners = [c[2], c[3], c[0], c[1]];
      changed();
    });
    done.addEventListener('click', () => {
      if (check()) return;
      confirmed = structuredClone(state);
      try { localStorage.setItem(STORE + cameraId, JSON.stringify(confirmed)); } catch (_) { /* works without saving */ }
      say('Camera ready.');
      if (onReady) onReady(structuredClone(confirmed));
    });
    cameras.addEventListener('change', () => open(cameras.value));
    again.addEventListener('click', () => open());
    video.addEventListener('resize', fitStage);
    function fitStage() {
      if (video.videoWidth) stage.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      draw();
    }
    const resized = new ResizeObserver(draw);

    async function open(deviceId) {
      const mine = ++turnId;
      release();
      confirmed = null;
      if (!panel.isConnected) container.append(panel);
      resized.observe(stage);
      controls.hidden = again.hidden = true;
      const fail = (text) => { release(); controls.hidden = true; again.hidden = false; problem(text); };
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        fail('The camera only works on a secure page. Open this page with an address that starts with https.');
        return;
      }
      say('Starting the camera.');
      const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
      let got = null;
      try {
        got = await navigator.mediaDevices.getUserMedia({
          audio: false, video: typeof deviceId === 'string' && deviceId ? { ...size, deviceId: { exact: deviceId } } : { ...size, facingMode: { ideal: 'environment' } },
        });
        if (mine !== turnId) { got.getTracks().forEach((t) => t.stop()); return; }
        stream = got;
        const [track] = stream.getVideoTracks();
        track.onended = () => fail('The camera stopped. Check it is still connected, then try again.');
        cameraId = track.getSettings().deviceId || '';
        video.srcObject = stream;
        await video.play();
        const all = await navigator.mediaDevices.enumerateDevices();
        if (mine !== turnId) return;
        const list = all.filter((d) => d.kind === 'videoinput');
        cameras.replaceChildren(...list.map((d, i) => el('option', { value: d.deviceId }, d.label || `Camera ${i + 1}`)));
        cameras.value = cameraId;
        cameraField.hidden = list.length < 2;
      } catch (error) {
        if (mine === turnId) fail(problemText(error));
        return;
      }
      state = structuredClone(saved(cameraId) || START);
      controls.hidden = false;
      fitStage();
      done.disabled = !!check();
      refresh();
      say('Loading hand tracking.');
      try {
        await root.PianoHands.load(api.baseUrl);
      } catch (_) {
        if (mine === turnId) fail('Hand tracking did not load. Check your connection, then try again.');
        return;
      }
      if (mine !== turnId) return;
      if (status.textContent === 'Loading hand tracking.') say(check());
      watcher = root.PianoHands.watch(video, (f) => { frame = f; draw(); });
    }

    function close() {
      turnId++;
      release();
      resized.disconnect();
      cancelAnimationFrame(drawing);
      drawing = 0;
      panel.remove();
    }

    // Only a view the player has confirmed counts, or one they confirmed on an earlier visit.
    return {
      open: () => open(), close, video,
      get calibration() { const c = confirmed || (cameraId && saved(cameraId)); return c ? structuredClone(c) : null; },
    };
  }

  const api = { create, baseUrl: '../vendor/' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoCameraSetup = api;
})(typeof self !== 'undefined' ? self : this);
