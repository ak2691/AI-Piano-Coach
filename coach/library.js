// The built-in pieces. Each one is free to use: see the credit inside its file.
(function (root) {
  'use strict';
  const PIECES = [
    { id: 'frere-jacques', title: 'Frère Jacques', composer: 'Traditional', level: 'Easiest', bars: 8,
      skills: ['short and smooth notes', 'getting louder and quieter'], file: '../pieces/frere-jacques.musicxml' },
    { id: 'twinkle', title: 'Twinkle, Twinkle', composer: 'Traditional', level: 'Easy', bars: 12,
      skills: ['smooth phrases', 'quiet and loud parts'], file: '../pieces/twinkle.musicxml' },
    { id: 'ode-to-joy', title: 'Ode to Joy', composer: 'Beethoven', level: 'Easy', bars: 16,
      skills: ['tune over chords', 'short notes', 'building up'], file: '../pieces/ode-to-joy.musicxml' },
    { id: 'minuet-in-g', title: 'Minuet in G', composer: 'Petzold', level: 'A step up', bars: 16,
      skills: ['independent hands', 'even runs'], file: '../pieces/minuet-in-g.musicxml' },
  ];
  const api = { PIECES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoLibrary = api;
})(typeof self !== 'undefined' ? self : this);
