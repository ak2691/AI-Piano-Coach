// The coach's pre-written words. A piano teacher has NOT reviewed these yet, and they
// are general practice advice rather than quotes from the books in docs/teaching-sources.md.
// The measurements come from assess.js. Nothing here claims to know why something happened.
(function (root) {
  'use strict';

  // Each tip: a title, what was heard, what to try, and which hand and speed to practice at.
  const TIPS = {
    notes: { title: 'Get the notes settled first', speed: 0.6,
      text: 'Some notes were missing or different from the sheet music. That\'s normal while you learn a part.',
      exercise: 'Play just these bars, slowly enough that you never have to guess. When it goes right three times in a row, speed up a little.' },
    pause: { title: 'Smooth out the stop', speed: 0.6,
      text: 'The beat stopped for a moment here.',
      exercise: 'Start one bar earlier and play slowly through the spot without stopping, even if a note goes wrong.' },
    rhythm: { title: 'Steady the beat', speed: 0.75,
      text: 'Some notes came early or late compared with your own beat.',
      exercise: 'Count out loud while you play. Press Hear it first and tap along, then play at that same slow speed.' },
    drift: { title: 'Keep one speed', speed: 0.8,
      text: 'Your speed changed between the start and the end.',
      exercise: 'Use the count-in, and pick the speed of the hardest bar for the whole section.' },
    voicing: { title: 'Let the tune sing out', speed: 0.8,
      text: 'The left hand was covering the tune.',
      exercise: 'Play the right hand alone and listen to the tune. Then add the left hand as quietly as you can.' },
    staccato: { title: 'Make the dotted notes shorter', speed: 0.8,
      text: 'Notes with a dot are meant to be short and bouncy, and yours rang on.',
      exercise: 'Tap each dotted note and let go right away. Keep the beat the same, so there is silence before the next note.' },
    legato: { title: 'Join the smooth notes', speed: 0.7,
      text: 'There were gaps between notes under a curved line, which are meant to flow into each other.',
      exercise: 'Hold each key until the next one goes down. Go slowly and listen for any silence between them.' },
    contrast: { title: 'Make loud and quiet more different', speed: 1,
      text: 'The quiet and loud parts sounded much the same.',
      exercise: 'Play the quiet part as softly as you can, then the loud part with a big, full sound. Overdo it at first.' },
    swapped: { title: 'Swap loud and quiet', speed: 1,
      text: 'A part marked quiet came out louder than a part marked loud.',
      exercise: 'Find the p (quiet) and f (loud) markings, then play one bar of each and listen to the difference.' },
    hairpin: { title: 'Shape the long wedge', speed: 0.9,
      text: 'The long wedge means changing the loudness little by little, and this went the other way.',
      exercise: 'Play only these bars. If it opens out, start very softly and let every bar grow. If it closes, do the opposite.' },
    fingering: { title: 'Try the written fingers', speed: 0.7,
      text: 'You used different fingers from the sheet here. That isn\'t a mistake, but the written ones may make the next notes easier to reach.',
      exercise: 'Play these bars slowly with the written finger numbers and see which feels easier.' },
    fewNotes: { title: 'Nearly there with the notes', speed: 0.7,
      text: 'Just a few notes were missing or different.',
      exercise: 'Play these bars slowly a few times, then go back to full speed.' },
    good: { title: 'That went well', speed: 1,
      text: 'The notes, the beat and the markings all came across.',
      exercise: 'Play it once more for fun, or pick a longer part.' },
    unsure: { title: 'Good notes, now listen to the shape', speed: 1,
      text: 'The notes and beat were there. I couldn\'t hear the markings clearly enough to judge them.',
      exercise: 'Try again with the microphone a little closer, or connect a digital piano with a USB cable.' },
  };

  // One line for each skill and result.
  const LINES = {
    notes: { good: 'You played the right notes', close: 'Most notes were right', off: 'Quite a few notes were missing or different' },
    rhythm: { good: 'Your beat was steady', close: 'Mostly steady, with a wobble or two', off: 'The beat was uneven', unsure: 'Not enough notes to judge the beat' },
    articulation: { good: 'Short and smooth notes came across', close: 'Short and smooth notes partly came across', off: 'Short or smooth notes didn\'t come across yet',
      unsure: 'I couldn\'t tell how short or smooth the notes were', none: 'No short or smooth markings here' },
    dynamics: { good: 'The loudness markings came across', close: 'You could show the loudness markings more', off: 'The loudness markings didn\'t come across yet',
      unsure: 'I couldn\'t compare the loudness markings', none: 'The loudness stays the same in this part' },
    voicing: { good: 'The tune stood out over the left hand', close: 'The tune and left hand were about equal', off: 'The left hand covered the tune',
      unsure: 'I couldn\'t compare your hands', none: 'Only one hand in this part' },
    fingering: { good: 'Your fingers matched the sheet', close: 'Mostly the written fingers', off: 'You used your own fingering',
      unsure: 'I couldn\'t see your fingers clearly enough', none: 'Turn on the camera to check your fingers' },
  };

  const REFUSED = {
    silent: 'I didn\'t hear any notes. Check that the piano is loud enough and try again.',
    lost: 'I couldn\'t match that to this part of the music. Check which bars are chosen and try again, slowly.',
  };

  const api = { TIPS, LINES, REFUSED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PianoTips = api;
})(typeof self !== 'undefined' ? self : this);
