// Shared by the test pages: records from the microphone, keeps takes on this device
// and turns them into sound files.
(function () {
  'use strict';

  // ---- Saving on this device ----
  const openStore = (name) => ({
    open() {
      if (!this.db) {
        this.db = new Promise((resolve, reject) => {
          const req = indexedDB.open(name, 1);
          req.onupgradeneeded = () => req.result.createObjectStore('takes', { keyPath: 'id' });
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }
      return this.db;
    },
    async run(mode, action) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('takes', mode);
        const req = action(tx.objectStore('takes'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    },
  });

  // ---- Recording ----
  const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
    process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
  });`;

  // onEnded runs if the phone stops the microphone by itself.
  async function startRecording(onEnded) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser can\'t use the microphone here. Open the https link in Safari.');
    }
    // Made before waiting for permission, because iPhones only allow it right after a tap.
    const context = new (window.AudioContext || window.webkitAudioContext)();
    let stream;
    try {
      // These phone features are meant for calls and would change how loud notes sound.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await context.resume();
      const chunks = [];
      let count = 0;
      const receive = (chunk) => {
        chunks.push(chunk);
        count += chunk.length;
        let peak = 0;
        for (let i = 0; i < chunk.length; i++) peak = Math.max(peak, Math.abs(chunk[i]));
        rec.peak = Math.max(peak, rec.peak * 0.97);
        // When the first sample was heard. Chunks can arrive late but never early, so the
        // earliest answer is the best one.
        rec.startedAt = Math.min(rec.startedAt, performance.now() - (count / context.sampleRate) * 1000);
      };
      const source = context.createMediaStreamSource(stream);
      let tap;
      if (context.audioWorklet) {
        const url = URL.createObjectURL(new Blob([TAP], { type: 'application/javascript' }));
        await context.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        tap = new AudioWorkletNode(context, 'tap');
        tap.port.onmessage = (e) => receive(e.data);
      } else {
        tap = context.createScriptProcessor(4096, 1, 1);
        tap.onaudioprocess = (e) => receive(e.inputBuffer.getChannelData(0).slice());
      }
      const mute = context.createGain();
      mute.gain.value = 0;
      const track = stream.getAudioTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};
      const rec = {
        peak: 0,
        startedAt: Infinity,
        autoVolume: settings.autoGainControl,
        seconds: () => count / context.sampleRate,
        async stop() {
          track.onended = null;
          source.disconnect();
          stream.getTracks().forEach((t) => t.stop());
          const samples = new Float32Array(count);
          let at = 0;
          for (const c of chunks.splice(0)) {
            if (at + c.length > samples.length) break;
            samples.set(c, at);
            at += c.length;
          }
          const sampleRate = context.sampleRate;
          await context.close();
          return { samples, sampleRate };
        },
      };
      track.onended = onEnded;
      source.connect(tap);
      tap.connect(mute).connect(context.destination);
      return rec;
    } catch (error) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      context.close();
      throw error;
    }
  }

  // ---- Sound files ----
  function wav(take) {
    const head = new DataView(new ArrayBuffer(44));
    const text = (at, s) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
    const bytes = take.pcm.length * 2;
    text(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
    head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
    head.setUint32(24, take.sampleRate, true); head.setUint32(28, take.sampleRate * 2, true);
    head.setUint16(32, 2, true); head.setUint16(34, 16, true);
    text(36, 'data'); head.setUint32(40, bytes, true);
    return new Blob([head, take.pcm], { type: 'audio/wav' });
  }

  // Opens the phone's share sheet, or downloads the files where there isn't one.
  const saveFiles = (takes, name) => shareFiles(takes.map((t) => new File([wav(t)], name(t), { type: 'audio/wav' })));

  async function shareFiles(files) {
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    for (const file of files) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }
  }

  window.PianoRecorder = { openStore, startRecording, wav, saveFiles, shareFiles };
})();
