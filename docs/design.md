# Design

Working document. "Decided" means agreed on. "Proposed" means the current suggestion, still open to change.

## The problem

Learning piano without a teacher is hard, and teachers cost money. Many people learn from Synthesia-style videos, which show which key to press and when, but not how it should *sound*.

**First user:** a self-taught beginner who learned from Synthesia videos, knows some music theory, can barely sight-read easy pieces, and has no teacher.

**One-line pitch:** "You learned the notes. Now make it music."

## Decided

- The focus is **musicality**. It also coaches correct notes and rhythm, but other apps already do that, so it is not what makes this one different.
- The player picks a piece and tries to match what is written on its sheet music: notes, rhythm, dynamics, articulation and timing marks.
- **Main purpose:** help the player learn a piece and play it as intended, by finding the parts that aren't there yet and coaching them. The gap to fill is between **measuring** a performance and **teaching** it.
- **Personalized:** the coach tracks what the player struggles with and recommends practice, and pieces, that work on it. This can be plain data science; it does not have to be AI.
- **An AI coach the player can talk to is the core of the app.** An LLM gives personal advice and answers questions using what the app measured, for this piece and across past ones. Math still does the measuring.
- **The coach speaks first.** It gives tips and reviews without being asked. Asking it questions is optional.
- **Cheap or free:** free with a monthly limit at launch. Any later paid plan must cost far less than private lessons.
- **Progression, not just difficulty:** recommend both exercises and pieces, chosen by skill (articulation, octaves, jumps, tempo changes, polyrhythm and so on) at a suitable level. Most work on weaknesses, some use strengths. Never only easy, medium, hard.
- The built-in library uses only music that is legally free to include. See [sheet-music-sources.md](sheet-music-sources.md).
- Ear training is an extra feature, not the core.
- Piano only.
- The digital piano over USB comes first because its data is exact. **The end goal is coaching on a grand piano through a microphone.**
- Settle the architecture before choosing songs.
- The first version judges against the **sheet music**. Expert performances are added as references later.
- **Fundamentals** are checked in every piece, marked or not: even runs, chord notes landing together, clean pedal changes, no accidental gaps or overlaps, melody louder than accompaniment. A marking on the sheet music overrides a fundamental.
- The coach must work for pieces with no expert recording, such as fan arrangements.
- Loudness is judged relative to the player's own range, not as an absolute level.
- **Feedback on dynamics is a general idea, not a strict grade.** Decent is good enough, especially for beginners. Never criticize a difference of a couple of decibels, and don't show decibels as feedback. What matters is whether quiet, medium and loud parts sound different from each other.
- Songs come in as **PDFs** (the most common case) or **MusicXML** exported from notation software such as MuseScore. Learning songs from videos is out of scope.
- The player can practice the **whole piece or any section** they choose, and repeat it as often as they like. Both are in the first version.
- **Notes first:** in each section, coach wrong notes and rhythm first. Musicality advice starts once they are mostly right.
- After playing, show **one main tip**, with an "In depth" button for the detailed explanation and everything else.
- **Loudness check:** before playing, the player plays a few low, middle and high notes softly, normally and loudly. Once per keyboard over USB; every session with a microphone, and again if the phone moves.
- The author has a digital piano with USB, so exact note data (MIDI) is available.
- No code until the design is settled, except the small mic test page described under Build order.

## Proposed

- **PDF conversion:** build and test on MusicXML first, then add PDFs. Convert with an existing tool, then have the player check the result against the PDF before practicing.
- Let the player add missing markings, such as "quiet" or "smooth".
- After a whole-piece run, suggest the one section most worth fixing. The player can take the suggestion or ignore it.
- While a section is still in the notes stage, show its markings as reminders ("this part is meant to be smooth") without judging them.
- On the feedback screen, highlight the bars on the sheet music, with buttons to hear it and try again. Show progress in plain words, not an overall score.
- **In depth** shows why the coach said it (the measurements, in plain words), the other problems found, and what went well.
- Slow practice is fine: judge rhythm against the player's own steady tempo, not the written speed.
- **Interpretation, later:** optional. Compare with one reference performance the player wants to sound like, such as the arranger's own. Check copyright and site terms before using any online recording.
- Word advice by source: firm for markings and fundamentals, a suggestion for unwritten interpretation.
- **Camera, later and optional:** one camera above the keys, for fingering only, after the sound coaching works well. No wrist or arm judging: it would need side views, and even those can't show tension. A finger that differs from the sheet music is a suggestion, not a mistake, because fingering varies with hand size. Unclear notes get a "?".
- Build a website designed to fit phones, not a native app.
- Give feedback after a performance, not live.
- Start with 3 to 5 easy public-domain pieces.

## What it coaches

| Skill | Meaning | What the note data shows |
|---|---|---|
| Articulation | Staccato (short), legato (smooth) | Note lengths, gaps and overlaps |
| Dynamics | Pianissimo to fortissimo, crescendos | How fast each key was struck |
| Voicing | Melody louder than accompaniment | Loudness of notes played together |
| Phrasing, rubato | Shaping a line, stretching time | Tempo and loudness curves |
| Pedaling | Clean or blurry changes | Pedal timing against chord changes, if the piano sends it |

First version: notes and rhythm, then **articulation, dynamics and voicing.** Pedaling and rubato come later.

### What it can't judge

Technique such as hand position, wrist tension and injury risk. The data shows symptoms (uneven notes), not causes (a tense wrist). The coach may say "these notes are uneven, so check for tension", but must not claim to know the cause. It can also show general posture tips, without claiming to have seen the player.

## How it decides what to say

There is no single right way to play a piece, so it judges in three layers:

1. **Fundamentals**, in every piece. The run is uneven, or the left hand covers the melody.
2. **The sheet music.** It says staccato, but the notes were held for 90% of their length. This wins if it disagrees with a fundamental.
3. **Interpretation, later and optional.** Compare with a *range* of experts where recordings exist: where they agree, it matters; where they differ, it is personal choice. Or compare with one performance the player likes, or with what they say they want ("gentle").

**Code measures and the LLM explains.** The LLM only receives measurements, so it should not invent problems. When the data is unclear, the coach says so.

### How we know the advice is right (proposed)

An LLM has read widely about piano, but its exact training sources aren't public, it has never played or taught, and it can be confidently wrong. So its general knowledge is not treated as a source.

1. **Teaching notes with sources.** Every note says where its advice came from: piano teaching books, published research or a named teacher. Written in our own words, not copied.
2. **A piano teacher reviews every note** before the coach can use it. Where teachers disagree, the note says so.
3. **The coach sticks to the notes** for exercises and technique, and "In depth" shows the source. If no note covers a question, it says so.
4. **Test it.** Teachers rate the advice without knowing which came from the LLM alone, the LLM with the notes, or a teacher.
5. **Check the result.** The app measures whether players improve after each exercise, which shows whether it helped them.

The coach gives no advice on pain or injury beyond stopping and seeing a teacher or doctor.

### The teaching loop (proposed)

Listen, pick one problem, find the likely cause, let the player **hear** the difference, give an exercise, check the next try, remember it.

**Extra feature, ear training:** sometimes ask "which of these two takes has the clearer melody?" before giving the answer.

### Recommendations (proposed)

1. **Skill profile:** a running level for each skill, updated from every performance, counting recent and confident measurements more.
2. **Tag pieces by skill:** work out from the MusicXML what each piece practices (staccato, legato, wide dynamics, fast runs) and how hard it is.
   Each piece gets a level **per skill**, not one overall difficulty.
3. **Match:** stretch one weak skill slightly and keep the others comfortable. Say why the piece was picked. Mix in pieces that use strengths.
4. **Learn what works:** favor the kinds of exercise that led to measured improvement for this player.

A skill the app has not seen yet counts as **unknown**, not weak. Suggest something short that tests it.

Pieces come from a built-in library of public-domain music, plus the songs the player imports. "Players like you" recommendations, as streaming sites do, need many users, so they come much later if at all.

This list of what teachers do is Claude's understanding, not research. Check it with a real piano teacher.

### Where AI is used (proposed)

Math finds the problems. AI is used only where math falls short:

1. **Hearing a grand piano:** a pretrained model turns microphone audio into notes. This is the main machine learning work.
2. **Finding the likely cause:** the same symptom can have several causes, so the coach asks the player to try a quick test (slower, one hand alone) and uses the measured result to narrow it down.
3. **Wording the lesson:** turn the recommendation (see above, which is math) into a short lesson for this player.
4. **Seeing the hands, later:** a pretrained model finds the fingers in video from above. The sound already gives the note and its time, so the camera only answers which finger was on that key. Math compares that with the fingering on the sheet music. Hard parts: thumbs passing under, fingers hiding each other, fast playing, and lining up video with sound.

**Where its advice comes from:** no training of our own LLM. Write a small library of teaching notes (problem, possible causes, quick test, exercise), ideally checked by a piano teacher. Code looks up the notes for the measured problem and gives them to the LLM with the player's history. Full RAG search is only worth adding if the library outgrows simple lookup.

**What the LLM gets for one lesson:** today's top problems with their numbers and bars, a short summary of the player's history, the matching teaching notes, and the exercises or pieces the math picked. It returns a short lesson. Code then checks that every bar, number and exercise it mentions was in what it was given, and falls back to the pre-written tip if not.

**Player history is not RAG.** It is numbers and labels in a database, so ordinary queries can sum up thousands of rows in a few lines ("staccato too long in 7 of the last 10 sessions, improving"). RAG is for searching large amounts of text, so it would only suit the teaching notes, if they grow large.

**The coach speaks first.** The player never has to know what to ask:

- After each performance: the main tip.
- Every so often, such as every 10 performances: a review of the biggest weaknesses, what improved and what to do next.

Math alone could list the weaknesses. The LLM's part is connecting them, explaining them for this player and turning them into a plan.

**The coach asks too.** Some things can't be measured: "Does your hand feel tense here?", "Did you mean to slow down?", "How long do you have today?" The answers, mostly one tap, change the advice.

**Asking the coach is optional**, for when the player is confused, disagrees or wants something specific.

**Talking to it:** the LLM is given a few lookups it can call: recent performances, one skill's history, the measurements for certain bars, the sheet music, the teaching notes, and recommended pieces. It chooses which ones a question needs, then answers from the results. It says so when the data can't answer.

**Testing it:** write a set of real questions with known answers from sample data, and measure how often the coach gets the facts right. Trained pianists rate the advice, with simple pre-written tips as the comparison. The pre-written tips are also the fallback if a check fails.

### How it talks

For a beginner: one idea at a time, plain words, always with sound, no sight-reading required.

> "Your left hand is covering the melody. Listen to yours, then to this one. Now play only the right hand, and add the left as quietly as you can."

**Possible standout feature:** play back the user's own performance, then the same performance with only one thing fixed.

## How it works

```
USB piano (MIDI) ─────────────┐
Microphone → pretrained model ├─► list of notes ─► match to score ─► measure ─► compare ─► coach
Sample performances ──────────┘   (which, when,                                score, experts,
                                   how hard, how long)                         intent
```

Every input becomes the same list of notes, so the rest of the app does not care where it came from.

1. **Choose a piece**, loaded as MusicXML, or as a PDF that is converted to MusicXML.
2. **Record** a performance.
3. **Match** it to the score, coping with slowing down, skipped bars and restarts. Use an existing library where possible.
4. **Measure** articulation, dynamics and voicing.
5. **Compare** with the score, experts and intent.
6. **Coach:** one piece of advice, with sound.
7. **Remember** sessions, find recurring problems and suggest what to practice.

Left and right hand come from the **sheet music**, not from listening. Both hands make the same kind of sound.

## Inputs

| Who | How | When |
|---|---|---|
| Digital piano with USB | Notes sent straight to the browser | First |
| No piano (visitors) | Built-in sample performances | First |
| Acoustic or grand piano | Phone or laptop microphone | Second |
| Seeing the hands | One phone or webcam above the keys, fingering only | Later, optional |

Browser MIDI works in Chrome and Edge, but not Safari, so iPhones would need the microphone or a native app.

### Without MIDI

Use a **pretrained** piano transcription model to turn audio into notes. Do not train a network on what sounds "correct": it would need thousands of expert-labelled recordings, experts disagree, and a score like "72% good" gives no reason to coach from.

Expected quality from a microphone (**a guess, not tested**):

| Skill | Expected |
|---|---|
| Timing, rubato | Good |
| Overall dynamics | Good, if automatic volume adjustment is off |
| Voicing | Fair |
| Staccato and legato | Fair, worse with pedal |
| Pedaling | Hardest, since room echo sounds like pedal |

**Possible machine learning work:** record MIDI and audio together. The MIDI is a free answer key for measuring the model and fine-tuning it on phone recordings. Acoustic recordings are still needed, because a digital piano does not sound quite like a grand.

## Expert references

- **MAESTRO** is a public research dataset with about 200 hours of skilled playing as audio and MIDI. The license is believed to be non-commercial. **Check it before publishing anything.**
- It is mostly advanced concert music, so it probably won't cover beginner pieces.
- Do not take recordings from YouTube or Spotify (copyright).
- **Proposed:** have several good pianists record each starter piece on a digital piano. University music students or a piano club are places to ask.

## Proposed stack

| Part | Choice |
|---|---|
| Screen | React, TypeScript, sheet music and falling notes together |
| Analysis | Python, FastAPI |
| Storage | PostgreSQL, plus cloud storage for recordings |
| Coach | An LLM API |
| Running it | Docker, GitHub Actions, AWS |

The analysis runs on the server, so a mobile app could be added later without rebuilding it.

## Cost and pricing (proposed)

**Rough LLM cost.** Assumes each coach message uses 5,000 tokens in and 1,000 out, and an active player gets 100 messages a month (20 practice days, 5 each). These are guesses to replace with real measurements. Hosting is extra. Prices from [Anthropic's price list](https://platform.claude.com/docs/en/about-claude/pricing), checked 2026-12-23. Other companies' models were not compared.

| Model | Per message | One active player a month | 50 active players a month |
|---|---|---|---|
| Claude Haiku 5.5 | $0.001 | $0.10 | $5 |
| Claude Sonnet 5.6 | $0.02 | $2 | $100 |
| Claude Opus 5.6 | $0.04 | $4 | $200 |

Use the cheapest model that passes the coach's question test.

**Keeping it low:**

- Measuring, scores of each try, replays and recommendations are math, so they use no LLM.
- One tip per practice run, not one per retry. Reviews only every so often.
- Sample performances for visitors use saved coach replies.
- A monthly message limit per player. After it, the math and pre-written tips keep working.
- A monthly spending limit on the LLM account, so the bill can't run away.

**Launch without ads or payments.** Consider a paid plan only if people keep coming back and hit the limit.

**Compared with lessons:** private lessons in the US run roughly $50 to $100 an hour, so about $200 to $400 a month for an hour each week ([Lessons.com](https://lessons.com/costs/piano-lessons-cost), [Thumbtack](https://www.thumbtack.com/p/piano-lessons-cost), [Ensemble Schools](https://www.ensembleschools.com/blog/average-cost-piano-lessons/); from search summaries, 2026-12-23). Prices vary a lot by place, and shorter or online lessons cost less.

Don't claim the app replaces a teacher. It can't see posture or tension. The honest claim is help for people who can't afford lessons, or between lessons.

## Testing whether it works

- **Planted problems:** take good performances, flatten the dynamics, make the left hand too loud or blur the articulation, then measure how often it notices and how often it raises a false alarm.
- **Blind rating:** trained pianists rate advice without knowing which came from the AI. The author is a beginner, so the author's ear is not the judge.
- **Progress log:** record the same piece now and weekly. This is one person's story, not proof that it works for everyone.

## Versions (proposed, to confirm once the design is finished)

**Version 1: the coach works.** One player, a USB keyboard and a few pieces.

- MusicXML import, plus 3 to 5 checked library pieces. PDFs can be converted outside the app for now.
- Loudness check
- Play the whole piece or any section
- Notes and rhythm first, then articulation, dynamics and voicing
- One main tip and "In depth", with the bars highlighted
- Hear yours, hear it fixed, try again, and compare the takes
- AI coach: personal tips, and answers to questions about what you played
- Saved performances
- Online, with sample performances for visitors without a piano

**Version 2: your songs, your plan.**

- PDF import with a checking step
- Skill profile, and recommended exercises and pieces from about 20 library pieces
- The coach uses the skill profile to plan practice
- Pedaling, if the piano sends pedal data

**Version 3: the grand piano.** Microphone input, tested against USB recordings made at the same time.

**Later:** ear training, rubato and phrasing, "sound like this", camera.

## Build order for version 1

0. **Small experiment first:** can the numbers hear the difference? The author wants to do this next: play one very easy piece several ways, changing the dynamics and touch.

   Proposed piece: the first 4 bars of **Frère Jacques** (C D E C, C D E C, E F G, E F G). It is traditional, needs no sheet music, and has few repeated notes, which can't be played fully connected.

   **Decided: the first test uses an iPhone's microphone, not USB.** The phone stays in one spot and the piano volume stays the same for every take.

   Proposed takes, one hand only, each played twice:
   - normal
   - short and bouncy
   - smooth and connected
   - all quiet, then all loud
   - starting quiet and getting louder

   Chart when each note starts, how loud it is, and how long it rings before the next one. It works if the same way of playing looks similar twice and different ways look clearly different. If not, try a pretrained transcription model, or USB, before building more. Both hands together come after this, because separating notes played at the same time needs a pretrained model.

   **To watch for:** the phone may adjust its own recording volume, which would hide loud and quiet. Ask the browser to turn that off, and check with the all-quiet and all-loud takes.

   **Running it:** one small web page that records and shows the charts, opened on the phone from GitHub Pages. Recordings stay on the phone unless saved elsewhere. No AI, accounts or database. Built 2026-12-24 and tested only with made-up piano sounds, not a real piano or iPhone. With those, short and smooth differ clearly, but normal and smooth can look the same because the last bit of each note blends into the next.

   **First real result (2026-12-24, an iPhone and the author's piano, one full take per style):** all 14 notes were heard in all six full takes, along with 3 to 15 extra sounds from knocks, a clock and notes counted twice. After matching to the tune, short notes filled about 43% of the time to the next note against 100% for smooth, loud was about 11 dB above quiet, and "getting louder" rose about 12 dB against a 2 dB drop for normal. Promising, but not proof.

   **Next step, built 2026-12-24:** the page knows the tune and ignores sounds that don't fit it. It puts random markings on the tune (pp, mf or ff, and staccato or legato) and shows which notes followed them.

   - The player records the tune all quiet and all loud first. That is the loudness check, and each pitch gets its own range because the room and phone favor some pitches.
   - Results are one plain comment per bar, such as "Bar 3: nice and quiet; short notes were clearly short", plus one line on whether the quiet, medium and loud parts sounded different. Near misses are worded gently, and single notes aren't marked unless they were missed or wrong. The numbers are under "Measurements".
   - Starting limits, to tune with real takes: staccato fills at most 60% of the time to the next note, legato at least 75%. On the player's own quiet-to-loud range, pp aims for the bottom, mf the middle and ff the top. A note can miss its target by 35% of the range or 4 dB, whichever is more, but never by more than 40% of the range.
   - Changed after the first real marked takes (2026-12-24): one key press heard as several sounds is joined into one note. A take that is louder or quieter overall than the loudness check is evened out first, so notes are judged against each other. A smooth note that dies away by itself gets "?" instead of "too short". Limit: if most of a take is played at the wrong loudness, evening it out can blame the wrong notes.
   - Only three loudness levels for now. Six would be too close together to trust from a phone.
   - **Result with a fresh loudness check (2026-12-24):** the loudness check takes were about 16 dB apart, against about 9 dB before. The next marked take got 14 of 14 for loudness and 11 of 11 for touch, with 2 notes too close to the room noise to judge. The player felt this was fair. It is one take, and a deliberate mistake hasn't been tried with a real piano yet.
   - **Problem found and fixed:** a take saved as "All quiet" but played with loud and quiet parts was still accepted as a loudness check, which turned loudness results for nearby takes into "?". The page now rejects a check if more than one note is missing, or if the same key typically varies by more than 6 dB.

   **Both hands, page built 2026-12-24, no real recordings yet.** Can a pretrained model hear chords, two hands and every marking through a phone?

   - The piece is all of Frère Jacques (8 bars) with our own simple left hand. It has staccato, slurs, one accent, quiet and loud, a crescendo and a decrescendo, so the exact right answer is known.
   - Six takes: plain, as marked (twice), right hand louder, left hand louder, and one with two planned mistakes. The plain take checks that it doesn't "hear" markings that weren't played.
   - The page only records. The player sends the sound files to a computer, where the models run.
   - Questions, in order: did it find the right notes, did it catch both mistakes, can it tell which hand was louder, and do the crescendo, accent and touch show up?
   - Models to compare (proposed): [Transkun](https://github.com/Yujia-Yan/Transkun) (51 MB) and [piano_transcription_inference](https://github.com/qiuqiangkong/piano_transcription_inference) (172 MB of weights). Both repositories are under the MIT license and are meant to give each note's start, end and loudness. [aria-amt](https://github.com/EleutherAI/aria-amt) (Apache 2.0) is a backup.
   - If it can't hear well enough, rely on USB for two-hand pieces.

1. Record and save performances
2. Match one short piece to its score
3. Measure articulation, dynamics and voicing, with planted-problem tests
4. One useful piece of advice, with before-and-after sound
5. "In depth", section practice and comparing takes
6. Put it online with sample performances

### First version of the coach, built 2026-12-26

Lives in `coach/`. It covers steps 1 to 5 above in a simple form, plus the camera, which was moved up from "later" at the author's request.

- **Stack for now:** plain JavaScript with no server. Everything runs in the browser, so it can go on GitHub Pages. The React and Python stack above is still only proposed.
- **Pieces:** Frère Jacques, Twinkle Twinkle, Ode to Joy and the first half of the Minuet in G. The Minuet was written out from memory, so check it against a published score.
- **Microphone:** Spotify's Basic Pitch finds the notes. Our own code then measures loudness and length from the sound. Transkun and the other models listed above were not compared.
- **No loudness check:** loud and quiet parts are only compared with each other inside one take.
- **Camera:** the player lines up four corners with the keys. A finger that differs from the sheet is only a suggestion.
- **Tips are pre-written.** The AI coach isn't connected, and no teacher has checked the tips or the fingering.
- **First phone tests, 2026-12-26:** worked next to the piano's speaker. On the music stand it missed notes that were played, mostly in chords, and heard very low notes that weren't. Adding a low thump to each key press in a simulation caused the same mistakes, so sound below the piece's lowest note is now removed. In two takes from the stand on 2026-12-28 every written note was then heard. The extra notes it still reported were thumps and a held note heard twice, so those no longer count. Note lengths from the stand are still doubtful.
- **Not tested yet:** overhead video. The scoring was tested on performances made by our own code, which are tidier than real ones.

## Similar products

**ROLI AI Music Coach** ([video](https://www.youtube.com/watch?v=zrYpXCfVhRE), [page](https://roli.com/campaign/ai-music-coach), checked 2026-12-23):

- Needs ROLI's Airwave infrared camera **and** a ROLI Piano or Piano M
- Tracks 27 joints per hand at 90 frames a second, with live spoken feedback
- Free in beta, then a paid tier with usage limits
- Its page focuses on hands, posture and movement. Only the marketing page was read, so it may cover some musicality too.

**Difference here:** works with a piano you already own, and focuses on sound.

**Orfeo** ([code](https://github.com/Squarebow/Orfeo), checked 2026-12-23 from its GitHub page and search results; its own site would not load):

- Free, open-source desktop app that turns MIDI and MusicXML files into falling-notes lessons, with looping, slow-down and chord names
- Practice mode listens to a USB keyboard, then gives a note-by-note review, bars to retry and progress over time
- No mention found of judging dynamics, articulation, voicing or pedal, or of microphone input or an AI coach
- Licensed GPL-3.0: copying its code would put license conditions on this project

**Percebe Expressive Piano** ([App Store](https://apps.apple.com/app/id1470600877), checked 2026-12-23) is the closest in idea:

- Grades dynamics (voicing), rhythm, rubato and notes against expert performances, using pieces from its own curriculum
- Articulation and pedal are not mentioned
- Looks abandoned: last update January 2021, a 2025 review says it never loads, and its website did not respond

**Recommendations in other apps** (search summaries only, 2026-12-23; none of these apps were tried):

- **Simply Piano:** reviews describe color-coded feedback on notes and timing, and a learning path shaped by things like preferred genre. Nothing found either way on dynamics, articulation or choosing songs by weakness.
- **[PianoLIT](https://apps.apple.com/bt/app/pianolit/id1435702585):** says it picks pieces by level, mood and technique. Its listing doesn't say it measures the player's own playing.

Only quick searches have been done, so **don't claim that nothing like this exists.** Researchers have studied expressive piano performance for years.

## Open questions

- [ ] What model is the piano? Does it send key loudness and pedal data?
- [ ] Is Frère Jacques the piece for the 4-bar experiment?
- [ ] Which 3 to 5 starter pieces?
- [ ] Who can record expert versions?
- [ ] Which piano teacher can review the teaching notes?
- [ ] Which of the [teaching sources found so far](teaching-sources.md) should the notes draw on?
- [ ] What do other apps already do for musicality?
- [ ] What does the MAESTRO license allow?
- [ ] Which score-matching library and transcription model?
- [ ] Which PDF-to-MusicXML converter, and how well does it catch small markings such as staccato dots?
- [x] Is seeing the hands wanted later? Yes, fingering only, from above, and optional.
