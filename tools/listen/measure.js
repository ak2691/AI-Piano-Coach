// Checks the listening code in real Chrome against rendered piano takes with known answers.
//   PIANO_SAMPLES     folder of piano samples (see render.js)
//   PUPPETEER_MODULES node_modules folder that holds puppeteer-core
//   LISTEN_OUT        folder for results, outside this repository
//   CHROME            path of the Chrome program
// Usage: node tools/listen/measure.js [--seeds 1,2,3] [--shift 0] [--save] [--again] [--detail]
//   --save keeps the network's answers, and --again reuses them in Node, without Chrome.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { render, play, writeWav } = require('./render.js');
const { NOTES, loudnessAt } = require('../../piece.js');
const PianoListen = require('../../coach/listen.js');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 8131;
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, other) => (flag(name) ? args[args.indexOf(`--${name}`) + 1] : other);

const SOUNDS = {
  clean: { sampleRate: 48000 },
  room: { sampleRate: 44100, echo: 0.35, echoSeconds: 0.5, noise: -62, lead: 0.2 },
  phone: { sampleRate: 48000, echo: 0.35, echoSeconds: 0.4, noise: -50, phone: true, gain: -6 },
};

// Every take has one wrong note and one chord left out, at places that move with the seed.
function makeTake(seed, shift) {
  const score = NOTES.map((n) => ({ ...n, midi: n.midi + shift }));
  const tune = score.map((n, i) => i).filter((i) => score[i].hand === 'right' && score[i].at > 2);
  const index = tune[(seed * 11) % tune.length];
  // Seed picks a neighbour white key or a neighbour black key.
  const wrong = { index, midi: score[index].midi + [2, -1, 1, -2][seed % 4] };
  const chords = [...new Set(score.filter((n) => n.hand === 'left').map((n) => n.at))]
    .map((at) => score.map((n, i) => i).filter((i) => score[i].hand === 'left' && score[i].at === at))
    .filter((c) => c.length > 1);
  const missing = chords[(seed * 5) % chords.length];
  const notes = play(score, { seed, bpm: 72 + (seed % 5) * 3, level: loudnessAt, wrong, missing });
  return { notes, wrong, missing: missing.map((i) => score[i]), score, expected: [...new Set(score.map((n) => n.midi))], bpm: 72 + (seed % 5) * 3 };
}

const quantile = (v, p) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.round((s.length - 1) * p)] : NaN; };
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

function compare(take, heard) {
  const pairs = [];
  const options = [];
  take.notes.forEach((t) => heard.forEach((h) => {
    if (t.midi === h.midi && Math.abs(t.start - h.start) <= 0.05) options.push([Math.abs(t.start - h.start), t, h]);
  }));
  const used = new Set();
  options.sort((a, b) => a[0] - b[0]).forEach(([, t, h]) => {
    if (used.has(t) || used.has(h)) return;
    used.add(t); used.add(h); pairs.push({ t, h });
  });
  const planted = take.notes.find((n) => n.index === take.wrong.index);
  const beat = 60 / take.bpm;
  const nearChord = (h) => take.missing.some((m) => h.midi === m.midi && Math.abs(h.start - (0.6 + m.at * beat)) < 0.12);
  return {
    pairs,
    missed: take.notes.filter((t) => !used.has(t)),
    extra: heard.filter((h) => !used.has(h)),
    wrongCaught: used.has(planted),
    chordCaught: !heard.some(nearChord),
  };
}

function summary(results) {
  const pairs = results.flatMap((r) => r.pairs);
  const starts = pairs.map(({ t, h }) => Math.abs(h.start - t.start) * 1000);
  const errors = [];
  const correlations = results.map((r) => {
    const a = r.pairs.map((p) => p.t.loudness);
    const b = r.pairs.map((p) => p.h.loudness);
    const ma = mean(a); const mb = mean(b);
    a.forEach((x, i) => errors.push(Math.abs((b[i] - mb) - (x - ma))));
    const top = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
    return top / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0));
  });
  const tune = pairs.filter(({ t }) => t.beats === 1);
  const length = (touch) => tune.filter(({ t }) => t.touch === touch).map(({ h, t }) => (h.end - h.start) / ((t.end - t.start) / (touch === 'short' ? 0.4 : 1.02)));
  const short = length('short');
  const long = length('long');
  let right = 0;
  short.forEach((s) => long.forEach((l) => { right += s < l ? 1 : s === l ? 0.5 : 0; }));
  const sure = pairs.filter(({ h }) => h.endSure);
  const all = results.reduce((s, r) => s + r.pairs.length + r.extra.length, 0);
  const truth = results.reduce((s, r) => s + r.pairs.length + r.missed.length, 0);
  const f = (x, n = 1) => Number(x.toFixed(n));
  return {
    takes: results.length,
    precision: f((100 * pairs.length) / all),
    // The same, leaving out extra notes the code itself calls doubtful.
    ifSure: f((100 * pairs.length) / (pairs.length + results.reduce((s, r) => s + r.extra.filter((h) => h.sure >= 0.5).length, 0))), recall: f((100 * pairs.length) / truth),
    startMs: `${f(quantile(starts, 0.5))} / ${f(quantile(starts, 0.95))}`, bias: f(mean(pairs.map(({ t, h }) => (h.start - t.start) * 1000))),
    loudCorr: f(mean(correlations), 3), loudErr: `${f(quantile(errors, 0.5))} / ${f(quantile(errors, 0.95))}`,
    shortLong: `${f(quantile(short, 0.5), 2)} / ${f(quantile(long, 0.5), 2)}`, split: f(100 * right / (short.length * long.length)),
    unsure: `${length('short').length ? tune.filter(({ t, h }) => t.touch === 'short' && !h.endSure).length : 0}+${tune.filter(({ t, h }) => t.touch === 'long' && !h.endSure).length}`,
    endMs: f(quantile(sure.map(({ t, h }) => Math.abs(h.end - t.end) * 1000), 0.5)), endSure: f((100 * sure.length) / pairs.length),
    badEnds: f((100 * sure.filter(({ t, h }) => Math.abs(h.end - t.end) > 0.2).length) / sure.length),
    wrong: `${results.filter((r) => r.wrongCaught).length}/${results.length}`,
    chord: `${results.filter((r) => r.chordCaught).length}/${results.length}`,
    seconds: results[0].seconds === undefined ? '' : f(quantile(results.map((r) => r.seconds), 0.5)),
  };
}

async function openChrome(folder) {
  const puppeteer = require(path.join(process.env.PUPPETEER_MODULES, 'puppeteer-core'));
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><meta charset="utf-8">'); return; }
    const base = url.startsWith('/out/') ? folder : ROOT;
    const file = path.join(base, url.replace(/^\/out\//, '/'));
    if (!file.startsWith(path.resolve(base)) || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(PORT, '127.0.0.1', resolve); });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args: ['--use-angle=d3d11'] });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error', e.message));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.addScriptTag({ url: '/coach/listen.js' });
  const loadMs = await page.evaluate(async () => {
    const from = performance.now();
    await Promise.all([PianoListen.load('vendor/'), PianoListen.load('vendor/')]);
    return performance.now() - from;
  });
  console.log(`loaded in ${(loadMs / 1000).toFixed(1)} s on ${await page.evaluate(() => tf.getBackend())}`);
  return {
    page,
    async close() { await browser.close(); server.closeAllConnections(); server.close(); },
  };
}

// Runs in the page.
async function inPage(url, sampleRate, expected, save) {
  const samples = new Float32Array(await (await fetch(url)).arrayBuffer());
  const from = performance.now();
  const before = tf.memory().numTensors;
  let kept = null;
  const performanceOf = await PianoListen.transcribe(samples, sampleRate, { expected, debug: save ? (h) => { kept = h; } : undefined });
  const text = (a) => { let s = ''; const b = new Uint8Array(a.buffer); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  return {
    heard: performanceOf, seconds: (performance.now() - from) / 1000, leaked: tf.memory().numTensors - before,
    kept: kept && { count: kept.count, frames: text(kept.frames), onsets: text(kept.onsets) },
  };
}

async function main() {
  const folder = path.resolve(process.env.LISTEN_OUT);
  if (folder.startsWith(ROOT)) throw new Error('LISTEN_OUT must be outside this repository.');
  fs.mkdirSync(folder, { recursive: true });
  const seeds = value('seeds', '1,2,3').split(',').map(Number);
  const shift = Number(value('shift', 0));
  const chrome = flag('again') ? null : await openChrome(folder);
  const table = {};
  try {
    for (const [sound, options] of Object.entries(SOUNDS)) {
      const results = [];
      for (const seed of seeds) {
        const take = makeTake(seed, shift);
        const name = `${sound}-${seed}-${shift}`;
        const audio = path.join(folder, `${name}.f32`);
        let out;
        if (flag('again')) {
          const raw = fs.readFileSync(audio);
          const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
          const saved = JSON.parse(fs.readFileSync(path.join(folder, `${name}.json`)));
          const floats = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
          const model = { count: saved.count, frames: floats(saved.frames), onsets: floats(saved.onsets) };
          let info;
          const heard = PianoListen.decode(PianoListen.resample(samples, options.sampleRate, PianoListen.RATE), model,
            { expected: flag('blind') ? null : take.expected, debug: (d) => { info = d; } });
          out = { heard, info };
        } else {
          const sound1 = render(take.notes, { ...options, seed });
          fs.writeFileSync(audio, Buffer.from(sound1.samples.buffer));
          writeWav(path.join(folder, `${name}.wav`), sound1);
          out = await chrome.page.evaluate(inPage, `/out/${name}.f32`, options.sampleRate, flag('blind') ? null : take.expected, flag('save'));
          if (out.leaked) console.log(`${name}: ${out.leaked} tensors were not freed`);
          if (out.kept) fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(out.kept));
          if (out.heard.warnings.length) console.log(name, out.heard.warnings);
        }
        const result = { ...compare(take, out.heard.notes), seconds: out.seconds };
        results.push(result);
        if (flag('ends')) {
          for (const { t, h } of result.pairs) if (t.touch === 'short' || (h.endSure && Math.abs(h.end - t.end) > 0.1)) console.log(name, t.midi, t.touch, t.start.toFixed(2), 'length', (t.end - t.start).toFixed(2), 'heard', (h.end - h.start).toFixed(2), h.endSure);
        }
        if (flag('loud')) {
          const off = mean(result.pairs.map(({ t, h }) => h.loudness - t.loudness));
          const by = {};
          result.pairs.forEach(({ t, h }) => { (by[t.midi] = by[t.midi] || []).push((h.loudness - t.loudness - off).toFixed(1)); });
          console.log(name, off.toFixed(1), JSON.stringify(by).replace(/"/g, ''));
        }
        if (flag('detail')) {
          const n = (x) => `${x.midi}@${x.start.toFixed(3)} ${x.loudness.toFixed(1)}`;
          const why = (t) => (out.info ? out.info.found.filter((c) => c.midi === t.midi && Math.abs(c.start - t.start) < 0.1) : [])
            .map((c) => `[${c.why} on ${c.on.toFixed(2)} ring ${c.ring.toFixed(2)} gain ${c.gain.toFixed(1)} loud ${c.loudness.toFixed(1)} at ${c.start.toFixed(3)}]`).join('');
          console.log(`${name}${out.info ? ` cents ${out.info.cents} noise ${out.info.noiseDb.toFixed(0)}` : ''}\n  missed ${result.missed.map((t) => n(t) + why(t)).join(', ')}\n  extra ${result.extra.map((t) => n(t) + why(t)).join(', ')}`);
        }
      }
      table[sound] = summary(results);
    }
  } finally {
    if (chrome) await chrome.close();
  }
  console.table(table);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { makeTake, compare, summary, SOUNDS };
