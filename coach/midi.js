// Listens to a piano plugged in by USB. The piano says exactly which key went down,
// when, and how fast, so nothing here has to guess.
(function (root) {
  'use strict';

  const SAME_PRESS_MS = 10;    // some pianos send every key through two ports at once

  // Key speed 1 to 127 as a dB-like number, so a step feels as big as it does on a microphone.
  const loudnessOf = (velocity) => 40 * Math.log10(Math.max(1, velocity) / 127);

  // Turns raw messages into notes. `startedAt` and message times are performance.now() in ms.
  function createTake(startedAt) {
    const held = new Map();    // port and key -> the note still down
    const notes = [];
    const warnings = [];
    let lost = false;
    const seconds = (t) => Math.max(0, (t - startedAt) / 1000);

    function release(id, t, sure) {
      const entry = held.get(id);
      if (!entry) return;      // pressed before the take began, or let go twice
      held.delete(id);
      entry.note.end = Math.max(entry.note.start, seconds(t));
      entry.note.endSure = sure;
    }
    function releaseAll(prefix, t) {
      for (const id of [...held.keys()]) if (id.startsWith(prefix)) release(id, t, false);
    }

    return {
      message(data, t, port = '') {
        if (!data || data.length < 3 || t < startedAt) return;
        const kind = data[0] & 0xf0;
        const channel = `${port}/${data[0] & 0x0f}/`;
        const id = channel + data[1];
        if (kind === 0x90 && data[2] > 0) {
          for (const [other, entry] of held) {
            if (other !== id && entry.note.midi === data[1] && t - entry.at < SAME_PRESS_MS) return;
          }
          release(id, t, false);    // a second press with no release in between: one message got lost
          const note = {
            midi: data[1], start: seconds(t), end: null, loudness: loudnessOf(data[2]), sure: 1, endSure: true,
          };
          held.set(id, { note, at: t });
          notes.push(note);
        } else if (kind === 0x80 || kind === 0x90) {
          release(id, t, true);
        } else if (kind === 0xb0 && (data[1] === 120 || data[1] >= 123)) {
          releaseAll(channel, t);   // "all notes off"
        }
        // The pedal is ignored on purpose: we want to know when the finger let go of the key.
      },
      unplugged(port, t) {
        releaseAll(`${port}/`, t);
        if (!lost) warnings.push('The piano was unplugged while you were playing, so some notes may be missing.');
        lost = true;
      },
      finish(t) {
        releaseAll('', t);
        if (!notes.length && !lost) warnings.push('No notes came from the piano. Check that it is on and plugged in.');
        notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
        return { source: 'midi', startedAt, seconds: seconds(t), notes, warnings };
      },
    };
  }

  let access = null;
  let take = null;
  let changed = null;

  const supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  const plugged = () => [...access.inputs.values()].filter((input) => input.state !== 'disconnected');
  const names = () => plugged().map((input) => input.name || 'Piano');

  function listen() {
    for (const input of plugged()) {
      input.onmidimessage = (e) => {
        if (take) take.message(e.data, e.timeStamp || performance.now(), input.id);
      };
    }
  }

  // onChange runs with { inputs } whenever a piano is plugged in or unplugged.
  async function connect(onChange) {
    if (!supported()) throw new Error('This browser can\'t talk to a USB piano. Use Chrome or Edge, or the microphone.');
    changed = onChange || null;
    if (!access) {
      try {
        access = await navigator.requestMIDIAccess();
      } catch (error) {
        throw new Error(error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
          ? 'The browser was not allowed to use the piano. Allow MIDI devices for this page, then try again.'
          : 'The USB piano could not be opened. Close other music apps, then try again.');
      }
      access.onstatechange = (e) => {
        const port = e.port;
        if (port && port.type === 'output') return;
        if (port && port.state === 'disconnected' && take) take.unplugged(port.id, performance.now());
        listen();
        if (changed) changed({ inputs: names() });
      };
    }
    listen();
    return { inputs: names() };
  }

  function start() {
    if (!access) throw new Error('Connect the piano first.');
    const mine = createTake(performance.now());
    take = mine;
    let result = null;
    return {
      stop() {
        if (!result) result = mine.finish(performance.now());
        if (take === mine) take = null;
        return result;
      },
    };
  }

  const api = { supported, connect, start, createTake, loudnessOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoMidi = api;
})(typeof self !== 'undefined' ? self : this);
