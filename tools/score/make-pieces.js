// Writes pieces/*.musicxml from the short notation below. Run: node tools/score/make-pieces.js
// One note is name:beats:fingers and then its touch. Notes joined with + are a chord, with
// one finger digit each, lowest note first.
// Touch: ( starts a slur, ) ends it, . is staccato, > is an accent.
'use strict';
const fs = require('fs');
const path = require('path');

const OURS = 'The left hand, markings and fingering are our own. A teacher has not checked the fingering.';
const twinkle = ['C4:1:1( C4:1:1 G4:1:4 G4:1:4', 'A4:1:5 A4:1:5 G4:2:4)', 'F4:1:4( F4:1:4 E4:1:3 E4:1:3', 'D4:1:2 D4:1:2 C4:2:1)'];
const twinkleMiddle = ['G4:1:5( G4:1:5 F4:1:4 F4:1:4', 'E4:1:3 E4:1:3 D4:2:2)'];
const twinkleLeft = ['C3:2:5 E3+G3:2:31', 'F3+A3:2:21 E3+G3:2:31', 'G3:2:1 C3:2:5', 'G3:2:1 C3:2:5'];
const twinkleMiddleLeft = ['E3:2:3 D3:2:4', 'C3:2:5 G3:2:1'];
const ode = ['E4:1:3( E4:1:3 F4:1:4 G4:1:5', 'G4:1:5 F4:1:4 E4:1:3 D4:1:2)', 'C4:1:1( C4:1:1 D4:1:2 E4:1:3'];
const odeOpen = [...ode, 'E4:1.5:3 D4:.5:2 D4:2:2)'];
const odeClose = [...ode, 'D4:1.5:2 C4:.5:1 C4:2:1)'];
const odeLeft = ['C3+E3+G3:4:531', 'B2+F3+G3:4:521', 'C3+E3+G3:4:531'];

const PIECES = [
  {
    file: 'frere-jacques', title: 'Frère Jacques', composer: 'Traditional', beats: 4, tempo: 80, fifths: 0,
    credit: `Traditional tune, long out of copyright. ${OURS}`,
    right: ['C4:1:1( D4:1:2 E4:1:3 C4:1:1)', 'C4:1:1. D4:1:2. E4:1:3.> C4:1:1.', 'E4:1:3( F4:1:4 G4:2:5)', 'E4:1:3( F4:1:4 G4:2:5)',
      'G4:.5:4 A4:.5:5 G4:.5:4 F4:.5:3 E4:1:2. C4:1:1.', 'G4:.5:4( A4:.5:5 G4:.5:4 F4:.5:3 E4:1:2 C4:1:1)', 'C4:1:4( G3:1:1 C4:2:4)', 'C4:1:4( G3:1:1 C4:2:4)'],
    left: ['C3+E3+G3:4:531', 'C3:2:5 G3:2:1', 'C3:2:5 E3+G3:2:31', 'C3:2:5 E3+G3:2:31', 'C3+G3:2:51 C3+G3:2:51', 'C3+G3:2:51 C3+G3:2:51', 'C3:4:5', 'C3:2:5 C3+E3:2:53'],
    levels: { 0: 'p', 16: 'f', 28: 'p' }, hairpins: [[8, 16, true], [20, 28, false]],
  },
  {
    file: 'twinkle', title: 'Twinkle, Twinkle', composer: 'Traditional', beats: 4, tempo: 88, fifths: 0,
    credit: `French folk tune “Ah! vous dirai-je, maman”, long out of copyright. ${OURS}`,
    right: [...twinkle, ...twinkleMiddle, ...twinkleMiddle, ...twinkle],
    left: [...twinkleLeft, ...twinkleMiddleLeft, ...twinkleMiddleLeft, ...twinkleLeft],
    levels: { 0: 'p', 16: 'f', 32: 'p' }, hairpins: [],
  },
  {
    file: 'ode-to-joy', title: 'Ode to Joy', composer: 'Ludwig van Beethoven', beats: 4, tempo: 96, fifths: 0,
    credit: `Theme from Symphony No. 9 (1824), long out of copyright. Simplified by us. ${OURS}`,
    right: [...odeOpen, ...odeClose, 'D4:1:2. D4:1:2. E4:1:3. C4:1:1.', 'D4:1:2. E4:.5:3( F4:.5:4 E4:1:3) C4:1:1.',
      'D4:1:3. E4:.5:4( F4:.5:5 E4:1:4) D4:1:3.', 'C4:1:2 D4:1:3 G3:2:1', ...odeClose],
    left: [...odeLeft, 'C3+G3:2:51 B2+G3:2:51', ...odeLeft, 'B2+G3:2:51 C3+G3:2:51',
      'B2+G3:2:51 C3+G3:2:51', 'B2+G3:2:51 C3+G3:2:51', 'B2+G3:2:51 C3+G3:2:51', 'C3+E3:2:53 B2+D3:2:53', ...odeLeft, 'B2+G3:2:51 C3+G3:2:51'],
    levels: { 0: 'mf', 32: 'p', 48: 'f' }, hairpins: [[40, 48, true]],
  },
  {
    file: 'minuet-in-g', title: 'Minuet in G (first half)', composer: 'Christian Petzold', beats: 3, tempo: 100, fifths: 1,
    credit: 'BWV Anh. 114, from the 1725 Notebook for Anna Magdalena Bach, long out of copyright. The original has no loudness, touch or finger markings, so those are our own. A teacher has not checked them.',
    right: ['D5:1:5 G4:.5:1( A4:.5:2 B4:.5:3 C5:.5:4', 'D5:1:5) G4:1:1. G4:1:1.', 'E5:1:5 C5:.5:1( D5:.5:2 E5:.5:3 F#5:.5:4', 'G5:1:5) G4:1:1. G4:1:1.',
      'C5:1:4 D5:.5:5( C5:.5:4 B4:.5:3 A4:.5:2', 'B4:1:3) C5:.5:4( B4:.5:3 A4:.5:2 G4:.5:1', 'F#4:1:2) G4:.5:1( A4:.5:2 B4:.5:3 G4:.5:1', 'A4:3:2)',
      'D5:1:5 G4:.5:1( A4:.5:2 B4:.5:3 C5:.5:4', 'D5:1:5) G4:1:1. G4:1:1.', 'E5:1:5 C5:.5:1( D5:.5:2 E5:.5:3 F#5:.5:4', 'G5:1:5) G4:1:1. G4:1:1.',
      'C5:1:4 D5:.5:5( C5:.5:4 B4:.5:3 A4:.5:2', 'B4:1:3) C5:.5:4( B4:.5:3 A4:.5:2 G4:.5:1)', 'A4:1:2 B4:.5:3( A4:.5:2 G4:.5:1 F#4:.5:2', 'G4:3:1)'],
    left: ['G3+B3+D4:2:531 A3:1:4', 'B3:3:3', 'C4:3:2', 'B3:3:3', 'A3:3:4', 'G3:3:5', 'D4:1:1 B3:1:3 G3:1:5', 'D4:1:1 D3:.5:5 C4:.5:1( B3:.5:2 A3:.5:3',
      'B3:2:2) A3:1:3', 'G3:1:5 B3:1:3 G3:1:5', 'C4:3:1', 'B3:1:2 C4:.5:1( B3:.5:2 A3:.5:3 G3:.5:4', 'A3:2:3) F#3:1:5', 'G3:2:4 B3:1:2', 'C4:1:2 D4:1:1 D3:1:5', 'G3:2:1 G2:1:5'],
    levels: { 0: 'mf', 24: 'p', 42: 'f' }, hairpins: [[36, 42, true]],
  },
];

const UNIT = 2;   // steps per quarter note
const TYPES = { 0.5: ['eighth'], 1: ['quarter'], 1.5: ['quarter', 1], 2: ['half'], 3: ['half', 1], 4: ['whole'] };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function read(bar, slurState, where) {
  let at = 0;
  const notes = bar.split(' ').map((token) => {
    const m = /^([A-G#0-9+]+):([\d.]+):(\d+)([().>]*)$/.exec(token);
    if (!m) throw new Error(`Can't read ${token} in ${where}`);
    const names = m[1].split('+');
    if (names.length !== m[3].length) throw new Error(`Fingers don't fit ${token} in ${where}`);
    const n = { names, beats: Number(m[2]), fingers: m[3], touch: m[4], at };
    if (n.touch.includes(')') && !slurState.open) throw new Error(`Slur ends without starting in ${where}`);
    if (n.touch.includes('(')) slurState.open = true;
    if (n.touch.includes(')')) slurState.open = false;
    at += n.beats;
    return n;
  });
  return { notes, total: at };
}

function staffXml(notes, staff, beatsPerBar) {
  const short = notes.map((n) => n.beats === 0.5);
  // Eighths are beamed two beats at a time, or as one run in 3/4.
  const sameBeam = (a, b) => short[a] && short[b] && (beatsPerBar === 3 || Math.floor(notes[a].at / 2) === Math.floor(notes[b].at / 2));
  return notes.map((n, i) => n.names.map((name, k) => {
    const [, step, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(name);
    const [type, dot] = TYPES[n.beats];
    const joinsLast = i > 0 && sameBeam(i - 1, i);
    const joinsNext = i + 1 < notes.length && sameBeam(i, i + 1);
    const beam = joinsLast && joinsNext ? 'continue' : joinsLast ? 'end' : joinsNext ? 'begin' : null;
    const first = k === 0;
    const marks = [
      first && n.touch.includes(')') ? '<slur type="stop" number="1"/>' : '',
      first && n.touch.includes('(') ? '<slur type="start" number="1"/>' : '',
      `<technical><fingering placement="${staff === 1 ? 'above' : 'below'}">${n.fingers[k]}</fingering></technical>`,
      first && /[.>]/.test(n.touch) ? `<articulations>${n.touch.includes('>') ? '<accent/>' : ''}${n.touch.includes('.') ? '<staccato/>' : ''}</articulations>` : '',
    ].join('');
    return `      <note>${first ? '' : '<chord/>'}<pitch><step>${step}</step>${sharp ? '<alter>1</alter>' : ''}<octave>${octave}</octave></pitch>` +
      `<duration>${n.beats * UNIT}</duration><voice>${staff === 1 ? 1 : 5}</voice><type>${type}</type>${dot ? '<dot/>' : ''}` +
      `<staff>${staff}</staff>${beam && first ? `<beam number="1">${beam}</beam>` : ''}<notations>${marks}</notations></note>`;
  }).join('\n')).join('\n');
}

function build(p) {
  const slurs = { right: {}, left: {} };
  const bars = p.right.map((_, b) => {
    const number = b + 1;
    const start = b * p.beats;
    const right = read(p.right[b], slurs.right, `${p.file} right hand bar ${number}`);
    const left = read(p.left[b], slurs.left, `${p.file} left hand bar ${number}`);
    for (const h of [right, left]) if (h.total !== p.beats) throw new Error(`${p.file} bar ${number} has ${h.total} beats`);
    const direction = (body) => `      <direction placement="below"><direction-type>${body}</direction-type><staff>1</staff></direction>\n`;
    let before = '';
    if (b === 0) before += `      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${p.tempo}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${p.tempo}"/></direction>\n`;
    // Every marking falls on the first beat of a bar.
    for (const [, to] of p.hairpins) if (to === start) before += direction('<wedge type="stop" number="1"/>');
    if (p.levels[start]) before += direction(`<dynamics><${p.levels[start]}/></dynamics>`);
    for (const [from, , louder] of p.hairpins) if (from === start) before += direction(`<wedge type="${louder ? 'crescendo' : 'diminuendo'}" number="1"/>`);
    const setup = b ? '' : `      <attributes><divisions>${UNIT}</divisions><key><fifths>${p.fifths}</fifths></key><time><beats>${p.beats}</beats><beat-type>4</beat-type></time><staves>2</staves>` +
      '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>\n';
    const end = b === p.right.length - 1 ? '\n      <barline location="right"><bar-style>light-heavy</bar-style></barline>' : '';
    return `    <measure number="${number}">\n${setup}${before}${staffXml(right.notes, 1, p.beats)}\n      <backup><duration>${p.beats * UNIT}</duration></backup>\n${staffXml(left.notes, 2, p.beats)}${end}\n    </measure>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>${esc(p.title)}</work-title></work>
  <identification>
    <creator type="composer">${esc(p.composer)}</creator>
    <rights>${esc(p.credit)}</rights>
  </identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
${bars.join('\n')}
  </part>
</score-partwise>
`;
}

const folder = path.join(__dirname, '../../pieces');
fs.mkdirSync(folder, { recursive: true });
for (const p of PIECES) fs.writeFileSync(path.join(folder, `${p.file}.musicxml`), build(p));
console.log(`Wrote ${PIECES.length} pieces.`);
