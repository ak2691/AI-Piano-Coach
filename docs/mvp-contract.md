# Piano coach MVP: shared contract

Static site. Plain JavaScript, no build step, no framework, no server code. It must work from
`python -m http.server` and from GitHub Pages in a SUBFOLDER, so every URL is relative.
The new app lives in `coach/`. The old test pages in the repo root must keep working unchanged.

## Module style
Same as the existing `analysis.js` and `piece.js`: an IIFE with 'use strict' that sets
`module.exports` in Node, otherwise one global on `self`. Pure logic must load in Node 20 with no
packages. Browser-only parts may touch the DOM only inside functions, never while loading.
Short, plain comments that say why. 2-space indent, single quotes, semicolons.
Text shown to the player: plain words, sentence case, short, kind, no jargon, no em dashes, no dB.

## Units
Time is in seconds. Score time is in quarter-note beats from the start of the piece (0-based).
MIDI note numbers. Loudness is in dB on any scale: only differences mean anything.

## Score  (coach/score.js -> PianoScore)
parse(xmlText) -> {
  title, composer, credit,                 // credit: who arranged it and why it is free
  tempo,                                   // quarter notes per minute, written
  meter: { beats, unit },                  // 3/4 -> { beats: 3, unit: 4 }
  totalBeats,
  bars: [{ number, at, beats }],           // number starts at 1
  notes: [{ id, hand: 'right'|'left', midi, name, at, beats, bar,
            finger: 1-5|null, staccato, accent, slur: groupId|null, slurEnd: bool }],
                                           // sorted by at, then midi. Ties are merged into one note.
  dynamics: [{ at, mark }],                // 'pp' 'p' 'mp' 'mf' 'f' 'ff'
  hairpins: [{ from, to, louder: bool }],
}
section(score, { fromBar, toBar, hands: 'both'|'right'|'left' }) -> same shape, only those bars and
  hands. `at` values are NOT shifted. Adds from, to (beats), fromBar, toBar, hands.
  dynamics includes the marking already in force at `from`.
levelAt(score, at) -> 0..1 or null       // pp 0, p .2, mp .4, mf .6, f .8, ff 1, glides in hairpins

## Performance  (what every input produces)
{ source: 'midi'|'mic'|'demo', startedAt,  // performance.now() in ms at time 0 of the take
  seconds,
  notes: [{ midi, start, end, loudness, sure: 0..1, endSure: bool }],  // sorted by start
  warnings: [string] }                     // plain words for the player

## Listening  (coach/listen.js -> PianoListen)
load(baseUrl) -> Promise                   // models, called early and safe to call twice
transcribe(samples: Float32Array, sampleRate, { expected: midi[]|null, onProgress(0..1) }) -> Promise<Performance>
  `expected` is the set of pitches in the section. It may help decide doubtful notes, but it must NOT
  hide wrong notes the player really played.
## USB piano  (coach/midi.js -> PianoMidi)
supported(), connect(onChange) -> Promise<{ inputs: [name] }>,
start() -> recorder with stop() -> Performance    // handles note-on velocity 0, sustain pedal, stuck notes

## Hands  (coach/hands.js -> PianoHands)
Frame: { t,                                // performance.now() in ms, when the picture was taken
         hands: [{ side: 'left'|'right', score, points: [21 x {x, y, z}] }] }   // x, y 0..1 of the picture
load(baseUrl) -> Promise
watch(videoElement, onFrame) -> { stop() }
Calibration: { corners: [4 x {x,y}], lowMidi, highMidi }
  corners are the outer corners of the visible run of keys in the picture, in the order far-left,
  far-right, near-right, near-left as the PLAYER sees the keyboard.
keyAt(calibration, point) -> { midi, u, v } | null
fingersFor(frames, calibration, notes, startedAt) ->
   [{ index, finger: 1-5|null, hand: 'left'|'right'|null, sure: 0..1 }]   // one per note, null = cannot tell

## Judging  (coach/assess.js -> PianoAssess)
assess(section, performance, { fingers }) -> {
  ok, reason,                              // ok false: could not follow the playing; reason is player text
  stage: 'notes'|'music',                  // notes and rhythm come first
  tempo: { bpm, steady: bool },
  notes: [{ id, status: 'right'|'wrong'|'missed', played: index|null, playedMidi,
            timing: 'ok'|'early'|'late'|null, offBeats, touch: 'ok'|'too long'|'too short'|'unsure'|null,
            finger: { played, written, result: 'ok'|'different'|'unsure' } | null }],
  extras: [{ index, midi, bar }],
  skills: { notes, rhythm, articulation, dynamics, voicing, fingering },
     // each { result: 'good'|'close'|'off'|'unsure'|'none', text, detail: [string], bars: [n] }
     // 'none' means the section has nothing of that kind to check
  tip: { skill, title, text, exercise, bars: [n], suggest: { fromBar, toBar, hands, speed } } }
## Demo player  (coach/demo.js -> PianoDemo)
perform(section, { bpm, seed, problems: [...] }) -> Performance

## Sheet music  (coach/sheet.js -> PianoScoreView)
create(container) -> { load(xmlText) -> Promise, showBars(from, to), mark(barColors), colorNotes(map id -> cssClass|color),
                       cursorAt(beat|null), onBarClick(fn), resize() }
## Playback  (coach/play.js -> PianoPlay)
load(baseUrl) -> Promise; playSection(section, { bpm, onBeat, onEnd, hands }) -> { stop() }
playNotes(performance.notes, { onEnd }) -> { stop() }; countIn({ bpm, beats, onBeat }) -> Promise & stop()

## Vendor  (vendor/, already prepared, do not add anything)
vendor/tfjs/tf.min.js, vendor/basic-pitch/model.json + bin, vendor/mediapipe/{vision_bundle.mjs,
vision_wasm_internal.js/.wasm, hand_landmarker.task}, vendor/osmd/opensheetmusicdisplay.min.js,
vendor/salamander/*.mp3 (A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5)

`baseUrl` is the path from the page to the vendor folder, e.g. '../vendor/'.
