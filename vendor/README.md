# Other people's work used by the coach

Copied here so the page works without a build step or outside servers. Downloaded 2026-12-26.

| Folder | What it is | Version | License | From |
|---|---|---|---|---|
| `basic-pitch/` | Spotify's Basic Pitch model, which finds notes in sound | 1.0.1 | Apache 2.0 | npm `@spotify/basic-pitch` |
| `tfjs/` | TensorFlow.js, which runs that model | 3.21.0 | Apache 2.0 | npm `@tensorflow/tfjs` |
| `mediapipe/` | MediaPipe Tasks Vision and Google's hand landmark model | 1.5.0, model `float16/1` | Apache 2.0 | npm `@mediapipe/tasks-vision` and storage.googleapis.com/mediapipe-models |
| `osmd/` | OpenSheetMusicDisplay, which draws the sheet music | 3.0.0 | BSD 3-Clause | npm `opensheetmusicdisplay` |
| `salamander/` | 11 piano notes from the Salamander Grand Piano by Alexander Holm | | CC BY 3.0 | tonejs.github.io/audio/salamander |

`coach/listen.js` includes our own version of Basic Pitch's note-finding steps, based on its Apache 2.0 source.
