// Runs the whole coach page in Chrome and saves pictures of it.
// Needs PUPPETEER (path to puppeteer-core), CHROME (path to Chrome) and OUT (a folder).
// Usage: node tools/app/browser.js look
//        node tools/app/browser.js mic take.wav [hands.mjpeg] [piece number, 0 first] [fromBar toBar]
// The sound file is used as the microphone and starts when the page opens the microphone.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require(process.env.PUPPETEER);

const ROOT = path.join(__dirname, '../..');
const OUT = process.env.OUT;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg' };
const [mode = 'look', wavFile, video, piece = '0', fromBar, toBar] = process.argv.slice(2);

// Serves the site from a subfolder, as GitHub Pages does.
const server = http.createServer((req, res) => {
  const name = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/site\//, '/'));
  if (!name.startsWith(ROOT) || !fs.existsSync(name) || fs.statSync(name).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] || 'application/octet-stream' });
  fs.createReadStream(name).pipe(res);
});

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/site/coach/index.html`;
  const args = ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio'];
  if (wavFile) args.push(`--use-file-for-fake-audio-capture=${path.resolve(wavFile)}%noloop`);
  if (video && video !== '-') args.push(`--use-file-for-fake-video-capture=${path.resolve(video)}`);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} ${m.location().url || ''}`); });
    page.on('requestfailed', (r) => { if (!r.url().startsWith('blob:')) errors.push(`request: ${r.url()}`); });
    await page.setViewport({ width: 1100, height: 900 });
    await page.goto(url, { waitUntil: 'networkidle0' });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = (name, fullPage = true) => page.screenshot({ path: path.join(OUT, `${mode}-${name}.png`), fullPage });
    const pick = async (n) => { await page.evaluate((i) => document.querySelectorAll('#pieces button')[i].click(), n); await pause(700); };
    const report = () => page.evaluate(() => ({
      tip: document.getElementById('tip-title').textContent, hidden: document.getElementById('result').hidden,
      message: document.getElementById('message').textContent, status: document.getElementById('status').textContent,
      skills: [...document.querySelectorAll('#skills li')].map((l) => `${l.querySelector('b').textContent}: ${l.querySelector('i').ariaLabel}`),
      depth: document.getElementById('depth').innerText,
    }));

    if (mode === 'look') {
      for (const [name, width] of [['wide', 1100], ['phone', 375]]) {
        await page.setViewport({ width, height: 900 });
        for (let n = 0; n < 4; n++) {
          await pick(n);
          const sheet = await page.$('#sheet');
          await sheet.screenshot({ path: path.join(OUT, `sheet-${name}-${n}.png`) });
          console.log(name, n, await page.evaluate(() => ({
            drawn: document.querySelectorAll('.vf-notehead').length, bars: document.querySelectorAll('.score-above button').length,
            sideways: document.documentElement.scrollWidth > innerWidth, sheet: document.getElementById('sheet').clientWidth,
            music: Math.round(document.querySelector('.score-music svg').getBoundingClientRect().width),
          })));
        }
        await pick(0);
        await page.click('input[value=demo]');
        for (const [i, label] of [[0, 'good'], [7, 'missed'], [2, 'left-loud']]) {
          await page.select('#demo', String(i));
          await page.click('#record');
          await pause(500);
          const r = await report();
          console.log(name, label, r.tip, '|', r.skills.join(', '), r.message);
          if (i) await shot(`${name}-${label}`);
        }
      }
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
      await shot('phone-dark');
      await page.click('#practice');
      console.log('practice', await page.evaluate(() => [from.value, to.value, document.querySelector('input[name=hand]:checked').value, speed.value]));
      await page.click('#test');
      console.log('test', await page.evaluate(() => document.getElementById('quiz').textContent));
      await page.click('#hear');
      await pause(1500);
      console.log('hearing', await page.evaluate(() => [document.getElementById('hear').textContent, document.querySelector('.score-line').hidden, document.querySelector('.score-line').style.transform]));
      await shot('phone-hearing', false);
      await page.click('#hear');
      console.log('stopped', await page.evaluate(() => [document.getElementById('hear').textContent, document.querySelector('.score-line').hidden]));
    } else {
      await pick(Number(piece));
      if (fromBar) { await page.select('#from', fromBar); await page.select('#to', toBar); }
      await page.select('#speed', '1');
      if (video && video !== '-') {
        await page.click('#camera');
        await page.waitForSelector('.camera-done', { visible: true });
        await pause(6000);
        await page.evaluate(() => document.querySelector('.camera-done').click());
        await pause(500);
      }
      // The models are warmed up first, so the take starts on time.
      await page.evaluate(() => window.PianoListen.load('../vendor/'));
      const seconds = (fs.statSync(wavFile).size - 44) / (2 * fs.readFileSync(wavFile).readUInt32LE(24));
      await page.click('#record');
      await pause(seconds * 1000 + 700);
      await shot('playing', false);
      const from = Date.now();
      await page.click('#record');
      await page.waitForFunction(() => !document.getElementById('result').hidden || document.getElementById('message').textContent, { timeout: 90000 });
      const r = await report();
      console.log(`Took ${((Date.now() - from) / 1000).toFixed(1)} s to listen back`);
      console.log(r.tip, '|', r.message, '\n', r.skills.join(', '), '\n', r.depth);
      await shot('result');
      // Saves the take, then reads both files back.
      fs.rmSync(path.join(OUT, 'saved'), { recursive: true, force: true });
      const client = await page.createCDPSession();
      await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve(OUT, 'saved') });
      await page.type('#note', 'Test note');
      // Copying is refused, so the text has to appear on the page instead.
      await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); });
      await page.click('#copy-take');
      await pause(300);
      console.log('text\n' + await page.evaluate(() => (copied.hidden ? 'NOT SHOWN' : copied.value)));
      await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.clip = t; }; });
      await page.click('#copy-take');
      await pause(300);
      console.log('copied', await page.evaluate(() => [window.clip === copied.value, document.getElementById('copy-take').textContent]));
      // Nobody can press the share window here, so note what it was offered and refuse it.
      await page.evaluate(() => {
        const allowed = navigator.canShare && navigator.canShare.bind(navigator);
        navigator.canShare = (data) => { window.offered = [data.files.map((f) => f.type), allowed ? allowed(data) : 'no sharing']; return false; };
      });
      await page.click('#save-take');
      await pause(2500);
      console.log('sharing', JSON.stringify(await page.evaluate(() => window.offered)));
      for (const f of fs.readdirSync(path.join(OUT, 'saved'))) {
        const data = fs.readFileSync(path.join(OUT, 'saved', f));
        if (f.endsWith('.wav')) console.log('saved', f, ((data.length - 44) / 2 / data.readUInt32LE(24)).toFixed(1), 'seconds');
        else { const j = JSON.parse(data); console.log('saved', f, j.note, j.title, j.part, j.heard.notes.length, 'notes heard,', j.report.ok ? j.report.tip.title : j.report.reason); }
      }
      // A second, unfollowed take on the same piece, then a reload: both must still copy, with their own notes.
      await pause(1600);
      await page.click('#record');
      await pause(5000);
      await page.click('#record');
      await page.waitForFunction(() => document.querySelectorAll('#history button').length === 2, { timeout: 60000 });
      await page.type('#note', 'Second note');
      await page.setViewport({ width: 375, height: 800 });
      await page.reload({ waitUntil: 'networkidle0' });
      await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.clip = t; }; document.getElementById('copy-all').click(); });
      await pause(300);
      console.log('all', await page.evaluate(() => window.clip.split('\n').filter((l) => /^(Piano|Note:|Tip|Not followed)/.test(l))));
      await page.evaluate(() => document.querySelectorAll('#history button')[1].click());
      await pause(300);
      console.log('older one', await page.evaluate(() => window.clip.split('\n').slice(0, 3)));
      await pause(1600);
      await shot('phone-result');
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(errors.length ? `Errors:\n${[...new Set(errors)].join('\n')}` : 'No page errors');
}
main().catch((e) => { console.error(e); process.exit(1); });
