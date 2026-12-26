// Tries the camera panel in a real Chrome with a pretend camera (see make-video.py).
// PUPPETEER = folder of puppeteer-core, CHROME = path of the browser, OUT = folder with hands.mjpeg.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require(process.env.PUPPETEER);

const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.OUT;
const PORT = 8132;
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="icon" href="data:,"><link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="camera.css">
<main><div class="card" id="box"></div></main><script src="hands.js"></script><script src="camera-setup.js"></script>
<script>window.ready = []; window.problems = [];
window.setup = PianoCameraSetup.create(document.getElementById('box'), { onReady: (c) => ready.push(c), onProblem: (t) => problems.push(t) });</script></html>`;
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split('?')[0]);
  if (name === '/coach/try.html') { res.setHeader('Content-Type', 'text/html'); res.end(PAGE); return; }
  const file = path.join(ROOT, name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1');

// Where make-video.py draws the keys.
const TRUE = [[120, 90], [1160, 90], [1210, 430], [70, 430]].map(([x, y]) => ({ x: x / 1280, y: y / 720 }));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME, headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${path.join(OUT, 'hands.mjpeg')}`],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(40000);
    const log = [];
    page.on('console', (m) => log.push(`${m.type()}: ${m.text().slice(0, 160)}`));
    page.on('pageerror', (e) => log.push('page error: ' + e.message));
    page.on('requestfailed', (r) => log.push('failed: ' + r.url()));
    await page.setViewport({ width: 375, height: 800, deviceScaleFactor: 2, hasTouch: true });
    // Time each picture's work, which is nearly all hand detection.
    await page.evaluateOnNewDocument(() => {
      window.work = [];
      const real = HTMLVideoElement.prototype.requestVideoFrameCallback;
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (fn) {
        return real.call(this, (...a) => { const t = performance.now(); fn(...a); work.push(performance.now() - t); });
      };
    });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    await page.goto(`http://localhost:${PORT}/coach/try.html`);
    const t0 = Date.now();
    await page.evaluate(() => setup.open());
    console.log('open took ms', Date.now() - t0, 'runs on', await page.evaluate(() => PianoHands.delegate));
    await page.screenshot({ path: path.join(OUT, 'start-375.png'), fullPage: true });

    // Two corners by mouse, one by touch, one by keyboard.
    const at = (i) => page.evaluate((n, q) => {
      const box = document.querySelector('.camera-stage').getBoundingClientRect();
      const h = document.querySelectorAll('.camera-corner')[n].getBoundingClientRect();
      return { from: [h.x + h.width / 2, h.y + h.height / 2], to: [box.x + q.x * box.width, box.y + q.y * box.height] };
    }, i, TRUE[i]);
    for (const i of [0, 1]) {
      const { from, to } = await at(i);
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 5 });
      await page.mouse.up();
    }
    const touch = await at(2);
    await page.touchscreen.touchStart(...touch.from);
    await page.touchscreen.touchMove(...touch.to);
    await page.touchscreen.touchEnd();
    await page.evaluate(() => document.querySelectorAll('.camera-corner')[3].focus());
    for (let k = 0; k < 11; k++) await page.keyboard.press('ArrowLeft');
    for (let k = 0; k < 26; k++) await page.keyboard.press('ArrowUp');
    await page.select('.camera-fields label:nth-child(1) select', '48');
    await page.select('.camera-fields label:nth-child(2) select', '83');
    await page.click('.camera-done');
    const cal = await page.evaluate(() => ready[0]);
    console.log('corner error, share of picture', cal.corners.map((c, i) => Math.hypot(c.x - TRUE[i].x, c.y - TRUE[i].y).toFixed(3)).join(' '), cal.lowMidi, cal.highMidi);

    console.log(await page.evaluate(async () => {
      const frames = [];
      const late = [];
      const watcher = PianoHands.watch(setup.video, (f) => { frames.push(f); late.push(performance.now() - f.t); });
      await new Promise((r) => setTimeout(r, 8000));
      watcher.stop();
      const mid = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
      const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t);
      const two = frames.filter((f) => f.hands.length === 2 && f.hands[0].side !== f.hands[1].side);
      return {
        frames: frames.length, bothHands: two.length,
        sidesRight: two.filter((f) => f.hands.find((h) => h.side === 'left').points[9].x < 0.5).length,
        medianGapMs: mid(gaps), smallestGapMs: Math.min(...gaps), medianDelayMs: mid(late), detectMs: mid(work), slowestMs: Math.max(...work.slice(10)),
        tips: frames[frames.length - 1].hands.map((h) => h.side + ' ' + [4, 8, 12, 16, 20].map((i) => (PianoHands.keyAt(setup.calibration, h.points[i]) || {}).midi).join(',')),
      };
    }));
    await page.screenshot({ path: path.join(OUT, 'ready-375.png'), fullPage: true });
    console.log('sideways scroll at 375', await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await page.setViewport({ width: 1280, height: 900, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.focus('.camera-corner');
    await page.keyboard.press('Tab');
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: path.join(OUT, 'ready-desktop-dark.png'), fullPage: true });

    console.log('after close', await page.evaluate(async () => {
      const track = setup.video.srcObject.getTracks()[0];
      setup.close();
      const first = track.readyState;
      // Closing while the camera is still starting must release it too.
      const pending = setup.open();
      setup.close();
      await pending;
      const stillOn = !!setup.video.srcObject;
      await setup.open();
      const remembered = !!setup.calibration;
      setup.close();
      return { first, stillOn, remembered, panelsLeft: document.querySelectorAll('.camera-setup').length };
    }));
    console.log(await page.evaluate(async () => {
      const real = navigator.mediaDevices.getUserMedia;
      for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError']) {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', name); };
        await setup.open();
      }
      navigator.mediaDevices.getUserMedia = real;
      return problems;
    }));
    await page.screenshot({ path: path.join(OUT, 'problem.png') });
    console.log('console:', [...new Set(log)]);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
