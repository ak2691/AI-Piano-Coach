# AI Piano Coach

A piano coach that works with the piano you already own and teaches you to play **musically**, not just correctly.

Most piano apps check whether you hit the right notes. This one listens to *how* you play (articulation, dynamics, voicing, phrasing), picks the one thing most worth fixing, and lets you hear the difference.

**Status (2026-12-26):** a first working version of the coach is in `coach/`. It has been tested with computer-made performances, not yet with a person at a piano.

## The coach

Pick one of four easy pieces (or open your own MusicXML file), choose the whole piece, some bars or one hand, or press **Test me on a part**. Play it, and the coach gives one tip, a line on each skill, and details if you want them: notes, rhythm, short and smooth notes, loud and quiet, tune over left hand, and fingers.

- **Microphone:** hears both hands and chords, on this device.
- **USB piano:** exact, in Chrome or Edge.
- **Camera, optional:** looks down at the keys and works out which finger played each note.
- **Share this take:** copy what the coach heard as text, or save the sound, to help improve it.
- **No piano:** sample players, each with a different problem.

Run `python -m http.server` in this folder and open `http://localhost:8000/coach/`. The microphone and camera need `localhost` or an https address.

- `coach/app.js`: the page
- `coach/score.js`, `library.js`, `pieces/`: reads the sheet music. `node tools/score/make-pieces.js` writes the built-in pieces
- `coach/sheet.js`, `play.js`: draw and play the music
- `coach/listen.js`, `midi.js`: turn a microphone or USB piano into notes
- `coach/hands.js`, `camera-setup.js`: find the fingers and match them to notes
- `coach/assess.js`, `tips.js`: compare the playing with the sheet music and choose the advice
- `coach/demo.js`: the sample players, also used to test the scoring
- `vendor/`: other people's libraries, models and piano sounds, with their licenses
- `docs/mvp-contract.md`: what each part passes to the next

## Mic test page

Record a short tune all quiet and all loud, so the page learns your range. Then play it with random loudness and touch markings, and get a short comment on each bar. A second view compares whole takes played in different styles. Takes are saved in the browser and are not uploaded.

- `mic-test.html` and `app.js`: the page (`index.html` opens the coach)
- `recorder.js` and `style.css`: recording, saving and the look, shared with the page below
- `analysis.js`: turns the sound into notes, loudness and length
- `tune.js`: finds the tune among the sounds, makes the markings and judges the notes
- `sheet.js`: draws the sheet music
- `tests/`: checks using made-up piano sounds. Run them with `node --test tests/`

### Both hands test

`mic-test-two-hands.html` shows a short two-hand piece with chords, staccato, slurs, an accent, a crescendo and a decrescendo. It records six takes to send to a computer, to find out whether a transcription model can hear them. It doesn't give feedback yet.

- `two-hands.js`: the page
- `piece.js`: every note and marking in the piece, and the takes to record
- `grand-staff.js`: draws the music

To open either page on a computer, run `python -m http.server` in this folder and go to `http://localhost:8000`.

## Docs

- [docs/design.md](docs/design.md): what it does, how it works, and what is decided or still open
- [docs/sheet-music-sources.md](docs/sheet-music-sources.md): where to find sheet music that is legally free to use
- [docs/teaching-sources.md](docs/teaching-sources.md): books and research the coach's advice could be based on
