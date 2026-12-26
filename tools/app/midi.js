// Plays a sample performance into the page through a pretend USB piano.
// Needs PUPPETEER and CHROME, and the site already served at SITE.
'use strict';
const fs = require('fs');
const path = require('path');
const puppeteer = require(process.env.PUPPETEER);
const { parse, section } = require('../../coach/score.js');
const { perform } = require('../../coach/demo.js');

(async () => {
  const part = section(parse(fs.readFileSync(path.join(__dirname, '../../pieces/frere-jacques.musicxml'), 'utf8')), { fromBar: 1, toBar: 4 });
  const { notes } = perform(part, { problems: ['legato-gaps'], seed: 5 });
  const events = notes.flatMap((n) => [[n.start, [0x90, n.midi, Math.round(127 * 10 ** (n.loudness / 40))]], [n.end, [0x80, n.midi, 0]]]).sort((a, b) => a[0] - b[0]);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args: ['--mute-audio'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.evaluateOnNewDocument(() => {
      window.fakePiano = Object.assign(new EventTarget(), { id: '1', name: 'Pretend piano', type: 'input', state: 'connected', connection: 'open', onmidimessage: null });
      navigator.requestMIDIAccess = async () => ({ inputs: new Map([['1', window.fakePiano]]), outputs: new Map(), onstatechange: null });
    });
    await page.goto(`${process.env.SITE}/coach/`, { waitUntil: 'networkidle0' });
    await page.select('#to', '4');
    await page.click('input[value=midi]');
    await page.click('#record');
    await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Playing'));
    await page.evaluate(async (list) => {
      const from = performance.now();
      for (const [at, data] of list) {
        const wait = from + at * 1000 - performance.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        const event = Object.assign(new Event('midimessage'), { data: Uint8Array.from(data) });
        Object.defineProperty(event, 'timeStamp', { value: performance.now() });
        if (window.fakePiano.onmidimessage) window.fakePiano.onmidimessage(event); else window.fakePiano.dispatchEvent(event);
      }
    }, events);
    await page.click('#record');
    await page.waitForFunction(() => !document.getElementById('result').hidden || document.getElementById('message').textContent, { timeout: 10000 });
    console.log(await page.evaluate(() => [document.getElementById('midi-state').textContent, document.getElementById('message').textContent, document.getElementById('tip-title').textContent, ...[...document.querySelectorAll('#skills li')].map((l) => l.innerText.replace(/\n+/g, ' '))]));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
