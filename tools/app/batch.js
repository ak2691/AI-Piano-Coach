// Checks the coach's advice from sound: sample players with planted faults are played on real
// piano recordings, heard by the page's own listening code in Chrome, then judged.
// Needs PIANO_SAMPLES, PUPPETEER and CHROME. Usage: node tools/app/batch.js room 1 [good,flat-dynamics]
// Add "save" and a folder to also write each take as a sound file with a silent lead-in.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require(process.env.PUPPETEER);
const { render, writeWav } = require('../listen/render.js');
const { parse, section } = require('../../coach/score.js');
const { assess } = require('../../coach/assess.js');
const { perform } = require('../../coach/demo.js');
const { PIECES } = require('../../coach/library.js');

const ROOT = path.join(__dirname, '../..');
const [sound = 'room', seedText = '1', only, save, folder] = process.argv.slice(2);
const seed = Number(seedText);
const SOUNDS = { clean: {}, room: { echo: 0.25, noise: -62 }, phone: { echo: 0.25, noise: -52, phone: true }, stand: { echo: 0.25, noise: -35, thump: 0, gain: -25 } };
const FAULTS = {
  good: null, 'flat-dynamics': ['dynamics'], 'left-too-loud': ['voicing'], 'staccato-too-long': ['articulation'],
  'legato-gaps': ['articulation'], 'uneven-rhythm': ['rhythm'], 'missed-notes': ['notes'], 'wrong-note': ['notes'],
};

async function main() {
  const server = http.createServer((req, res) => {
    const name = path.join(ROOT, new URL(req.url, 'http://x').pathname);
    if (req.url === '/') { res.end('<!DOCTYPE html><script src="/coach/listen.js"></script>'); return; }
    if (!name.startsWith(ROOT) || !fs.existsSync(name)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
    fs.createReadStream(name).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => PianoListen.load('/vendor/'));
    for (const fault of only ? only.split(',') : Object.keys(FAULTS)) {
      for (const p of PIECES) {
        const part = section(parse(fs.readFileSync(path.join(ROOT, 'coach', p.file), 'utf8')));
        if (fault === 'staccato-too-long' && !part.notes.some((n) => n.staccato)) continue;
        const played = perform(part, { seed, bpm: part.tempo * 0.9, problems: FAULTS[fault] ? [fault] : [] });
        const take = render(played.notes, { ...SOUNDS[sound], seed, sampleRate: 44100 });
        if (save) {
          const lead = new Float32Array(Math.round(4.5 * take.sampleRate));
          const samples = new Float32Array(lead.length + take.samples.length);
          samples.set(take.samples, lead.length);
          writeWav(path.join(folder, `${p.id}-${fault}.wav`), { samples, sampleRate: take.sampleRate });
        }
        const pcm = Buffer.from(take.samples.buffer, take.samples.byteOffset, take.samples.byteLength).toString('base64');
        const heard = await page.evaluate(async (text, rate, expected) => {
          const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
          return PianoListen.transcribe(new Float32Array(bytes.buffer), rate, { expected });
        }, pcm, take.sampleRate, [...new Set(part.notes.map((n) => n.midi))]);
        const r = assess(part, heard);
        const list = r.ok ? Object.entries(r.skills).filter(([k]) => k !== 'fingering').map(([k, s]) => `${k.slice(0, 5)} ${s.result}`).join(', ') : r.reason;
        const bad = r.ok ? Object.entries(r.skills).filter(([, s]) => ['off', 'close'].includes(s.result)).map(([k]) => k) : [];
        const right = FAULTS[fault] ? r.ok && FAULTS[fault].some((k) => bad.includes(k)) : r.ok && !Object.values(r.skills).some((s) => s.result === 'off');
        console.log(`${right ? 'ok  ' : 'MISS'} ${sound} ${fault} | ${p.id} | ${r.ok ? r.tip.title : ''} | ${list}`);
        if (process.env.DETAIL && !right && r.ok) console.log('     ', Object.values(r.skills).flatMap((s) => s.detail).join(' / '));
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
