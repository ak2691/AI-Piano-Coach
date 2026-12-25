# AI Piano Coach

A piano coach that works with the piano you already own and teaches you to play **musically**, not just correctly.

Most piano apps check whether you hit the right notes. This one listens to *how* you play (articulation, dynamics, voicing, phrasing), picks the one thing most worth fixing, and lets you hear the difference.

**Status (2026-12-24):** still designing. The only code is a small test page that checks whether a phone's microphone can hear *how* a melody is played.

## Mic test page

Record a short tune all quiet and all loud, so the page learns your range. Then play it with random loudness and touch markings, and get a short comment on each bar. A second view compares whole takes played in different styles. Takes are saved in the browser and are not uploaded.

- `index.html` and `app.js`: the page
- `recorder.js` and `style.css`: recording, saving and the look, shared with the page below
- `analysis.js`: turns the sound into notes, loudness and length
- `tune.js`: finds the tune among the sounds, makes the markings and judges the notes
- `sheet.js`: draws the sheet music
- `tests/`: checks using made-up piano sounds. Run them with `node --test tests/`

### Both hands test

`two-hands.html` shows a short two-hand piece with chords, staccato, slurs, an accent, a crescendo and a decrescendo. It records six takes to send to a computer, to find out whether a transcription model can hear them. It doesn't give feedback yet.

- `two-hands.js`: the page
- `piece.js`: every note and marking in the piece, and the takes to record
- `grand-staff.js`: draws the music

To open either page on a computer, run `python -m http.server` in this folder and go to `http://localhost:8000`.

## Docs

- [docs/design.md](docs/design.md): what it does, how it works, and what is decided or still open
- [docs/sheet-music-sources.md](docs/sheet-music-sources.md): where to find sheet music that is legally free to use
- [docs/teaching-sources.md](docs/teaching-sources.md): books and research the coach's advice could be based on
