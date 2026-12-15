// Original scores for PushFlow. Run with node scripts/compose.mjs.
// Time within each measure is written in sixteenths, including fractional
// sixteenths for swing and triplets. Scale degrees count from zero in minor.
// Bass notes: [attack, length, degree above local root, patch (a/b/c)].
// Treble notes: [attack, length, degree above tonic]. One array per bar.
import { mkdirSync, writeFileSync } from 'node:fs';
import { writeMidi } from 'midi-file';

const scores = [
  {
    id: 'low-lantern', title: 'Low Lantern', style: 'Sparse halftime',
    bpm: 138, key: 'D minor', tonic: 26, signature: -1,
    form: [8, 8, 4, 16, 8, 4, 16, 8],
    patches: ['Wane', 'Echo', 'Bells', 'Mist'],
    roots: [0, 0, 5, 4], kicks: [[0], [0, 11]], hats: [2, 6, 10, 14],
    rim: [[], [6]], swing: 0.12,
    bass: [
      [[0, 7], [11, 1, 4, 'b']], [[2, 9]],
      [[0, 7], [11, 1, 4, 'b']], [[2, 5], [12, 1, 2, 'b']],
    ],
    lead: [
      [[2, 3, 4], [7, 5, 2]], [[8, 6, 0]],
      [[2, 3, 5], [7, 5, 2]], [[6, 2, 1], [10, 4, 0]],
    ],
    motif: 'Low swell with a single fifth in the gap',
    variations: ['The bells echo the verse at the end of each eight bars.', 'Drop B delays the sub entrance in even measures and doubles the echo.'],
  },
  {
    id: 'ratchet', title: 'Ratchet', style: 'Riddim call and response',
    bpm: 146, key: 'F minor', tonic: 29, signature: -4,
    form: [4, 8, 8, 16, 4, 8, 16, 4],
    patches: ['Clamp', 'Bark', 'Reed', 'Wire'],
    roots: [0, 0, 0, 6], kicks: [[0, 6, 10], [0, 4, 11]], hats: [0, 2, 4, 6, 10, 12, 14],
    rim: [[7, 15], [3, 7]], swing: 0.1,
    bass: [
      [[0, 2], [3, 2], [6, 1], [10, 2, 0, 'b'], [13, 2, 0, 'b']],
      [[0, 2, 0, 'b'], [3, 2, 0, 'b'], [6, 1, 0, 'b'], [10, 2], [13, 2]],
      [[0, 2], [3, 2], [6, 1], [10, 2, 4, 'b'], [13, 2, 0, 'b']],
      [[0, 2, 0, 'b'], [3, 2, 0, 'b'], [6, 1, 0, 'b'], [10, 1], [12, 1], [14, 1]],
    ],
    lead: [
      [[0, 1, 0], [3, 1, 4], [6, 1, 7]], [[10, 2, 6], [13, 2, 4]],
      [[0, 1, 0], [3, 1, 4], [6, 1, 7]], [[10, 1, 6], [12, 1, 4], [14, 1, 1]],
    ],
    motif: 'Three calls before the backbeat, two answers after',
    variations: ['The bass voices trade places in the second bar.', 'In Drop B Clamp imitates Bark and the replies rise an octave.'],
  },
  {
    id: 'glass-tide', title: 'Glass Tide', style: 'Melodic dubstep',
    bpm: 140, key: 'A minor', tonic: 33, signature: 0,
    form: [8, 8, 8, 16, 8, 8, 16, 8],
    patches: ['Bloom', 'Grit', 'Prism', 'Choir'],
    roots: [5, 2, 6, 0], kicks: [[0, 7, 10], [0, 5, 12]], hats: [2, 4, 6, 10, 12, 14],
    rim: [[14], [6, 15]], swing: 0.04,
    bass: [
      [[0, 6], [7, 1, 2, 'b'], [10, 5]],
      [[0, 4], [5, 2, 4, 'b'], [10, 2, 2, 'b'], [12, 3]],
      [[0, 6], [7, 1, 2, 'b'], [10, 5]],
      [[0, 3], [4, 3, 4], [10, 1, 4, 'b'], [12, 1, 2, 'b'], [14, 1, 0, 'b']],
    ],
    lead: [
      [[2, 2, 7], [4, 3, 9], [8, 3, 7], [12, 2, 5]],
      [[0, 6, 4], [7, 1, 5], [9, 2, 4], [12, 3, 2]],
      [[2, 2, 6], [4, 3, 8], [8, 2, 6], [11, 2, 4], [14, 1, 3]],
      [[0, 3, 2], [4, 2, 4], [7, 5, 7]],
    ],
    features: [['Drop A', 4, 4], ['Drop B', 8, 4]],
    motif: 'Prism arches over F, C, G and A minor',
    variations: ['The breakdown presents the solo against sustained sevenths.', 'Drop B lifts the lead an octave over the returning chord progression.'],
  },
  {
    id: 'stone-skips', title: 'Stone Skips', style: 'Percussive dubstep',
    bpm: 148, key: 'E minor', tonic: 28, signature: 1,
    form: [4, 12, 4, 16, 8, 4, 20, 4],
    patches: ['Hollow', 'Knock', 'Wood', 'Reverb'],
    roots: [0, 3, 0, 4], kicks: [[0, 3, 10], [0, 6, 11, 14]],
    hats: [0, 2, 4, 5, 6, 8, 10, 12, 14, 15],
    rim: [[1, 5, 7, 12], [2, 5, 9, 13]], swing: 0.19,
    bass: [
      [[0, 3], [6, 1, 4, 'b'], [10, 3]],
      [[2, 1, 0, 'b'], [6, 1, 2, 'b'], [11, 2], [14, 1, 0, 'b']],
      [[0, 3], [6, 1, 4, 'b'], [10, 2], [13, 1, 2, 'b']],
      [[2, 1, 0, 'b'], [6, 1, 2, 'b'], [11, 2, 4]],
    ],
    lead: [
      [[1, 1, 2], [5, 1, 4], [12, 1, 7]], [[2, 1, 5], [9, 1, 3], [13, 1, 0]],
      [[1, 1, 2], [5, 1, 4], [12, 1, 7]], [[2, 1, 4], [6, 1, 1], [11, 1, 4]],
    ],
    motif: 'Rim and tom cross-rhythm answering the kick',
    variations: ['Quiet snares fill the gaps around the backbeat.', 'Drop B moves the tom response ahead of beat three and ends with a four-bar coda.'],
  },
  {
    id: 'arc-weld', title: 'Arc Weld', style: 'Sustains and stabs',
    bpm: 142, key: 'C minor', tonic: 24, signature: -3,
    form: [8, 8, 8, 16, 4, 4, 16, 8],
    patches: ['Bow', 'Stab', 'Arc', 'Brass'],
    roots: [0, 0, 3, 5], kicks: [[0, 6], [0, 10, 13]], hats: [2, 6, 7, 10, 14],
    rim: [[11], [7, 15]], swing: 0.07,
    bass: [
      [[0, 14], [3, 1, 4, 'b'], [6, 1, 4, 'b'], [11, 1, 2, 'b']],
      [[0, 7], [3, 1, 4, 'b'], [7, 1, 4, 'b'], [10, 5], [13, 1, 2, 'b']],
      [[0, 14], [3, 1, 4, 'b'], [6, 1, 4, 'b'], [11, 1, 2, 'b']],
      [[0, 9], [3, 1, 4, 'b'], [6, 1, 4, 'b'], [10, 1, 4, 'b'], [12, 1, 2, 'b'], [14, 1, 0, 'b']],
    ],
    lead: [
      [[2, 9, 4], [12, 3, 2]], [[0, 6, 0], [7, 1, 2], [10, 5, 4]],
      [[0, 9, 5], [10, 3, 3], [14, 1, 2]], [[0, 3, 0], [5, 1, 2], [8, 4, 5]],
    ],
    features: [['Drop B', 4, 4]],
    motif: 'Two sparks against a held fundamental',
    variations: ['Stabs continue as Bow releases on bar four.', 'Drop B trades sustained tones for twin pulses under the Arc solo.'],
  },
  {
    id: 'slip-current', title: 'Slip Current', style: 'Syncopated bass',
    bpm: 144, key: 'F# minor', tonic: 30, signature: 3,
    form: [4, 8, 8, 16, 8, 8, 16, 8],
    patches: ['Pull', 'Push', 'Pluck', 'Keys'],
    roots: [0, 6, 3, 0], kicks: [[0, 5, 11], [0, 7, 12, 15]], hats: [2, 5, 7, 10, 13, 15],
    rim: [[3, 10], [4, 13]], swing: 0.14,
    bass: [
      [[2, 2], [5, 1, 2, 'b'], [7, 1, 4], [10, 2, 2, 'b'], [13, 1]],
      [[1, 1, 4, 'b'], [4, 2], [7, 1, 2, 'b'], [9, 2, 4], [12, 1, 2, 'b'], [15, 0.75]],
      [[2, 2], [5, 1, 2, 'b'], [7, 1, 4], [10, 2, 2, 'b'], [13, 1]],
      [[1, 1, 4, 'b'], [4, 2], [7, 1, 2, 'b'], [11, 2], [14, 1, 4, 'b']],
    ],
    lead: [
      [[0, 2, 4], [4, 1, 2], [9, 1, 4], [12, 1, 7]],
      [[0, 1, 6], [3, 1, 4], [6, 1, 3], [11, 1, 1]],
      [[0, 2, 5], [4, 1, 3], [9, 1, 5], [12, 1, 7]],
      [[0, 1, 4], [3, 1, 2], [6, 1, 1], [9, 2, 0]],
    ],
    motif: 'Offbeat bass moves one sixteenth earlier on the answer',
    variations: ['Pluck occupies the spaces left by the bass line.', 'Drop B suspends the repeated offbeats for triplets.'],
  },
  {
    id: 'cut-vowels', title: 'Cut Vowels', style: 'Vocal chops',
    bpm: 145, key: 'G minor', tonic: 31, signature: -2,
    form: [8, 8, 4, 16, 12, 8, 16, 4],
    patches: ['Hum', 'Dub', 'Flute', 'Glass'],
    roots: [0, 2, 5, 6], kicks: [[0, 4, 10], [0, 6, 12]], hats: [0, 2, 6, 10, 14],
    rim: [[5, 13], [3, 11]], swing: 0.08,
    bass: [
      [[0, 6], [10, 2, 0, 'b']], [[0, 5], [12, 2, 4, 'b']],
      [[0, 6], [10, 2, 0, 'b']], [[0, 4], [6, 1, 2, 'b'], [12, 2, 0, 'b']],
    ],
    lead: [
      [[2, 3, 0], [6, 1, 2], [9, 4, 4]], [[0, 5, 6], [6, 1, 4], [10, 4, 2]],
      [[2, 3, 0], [6, 1, 2], [9, 4, 5]], [[2, 3, 6], [6, 1, 4], [8, 4, 1]],
    ],
    features: [['Breakdown', 4, 4]],
    motif: 'Ah, ee and oh spell a staggered three-syllable hook',
    variations: ['Flute states the hook without the vocal triggers in the breakdown.', 'The final syllables stutter in Drop B.'],
  },
  {
    id: 'night-bloom', title: 'Night Bloom', style: 'Atmospheric dubstep',
    bpm: 139, key: 'Bb minor', tonic: 34, signature: -5,
    form: [16, 8, 8, 16, 12, 8, 16, 12],
    patches: ['Haze', 'Pearl', 'Halo', 'Cloud'],
    roots: [0, 5, 2, 4], kicks: [[0, 10], [0, 5, 13]], hats: [2, 6, 10, 14],
    rim: [[7], [11]], swing: 0.16,
    bass: [
      [[0, 9], [12, 2, 4, 'b']], [[2, 8], [11, 1, 2, 'b'], [14, 1, 4, 'b']],
      [[0, 9], [12, 2, 4, 'b']], [[2, 7], [10, 1, 4, 'b'], [13, 2, 2, 'b']],
    ],
    lead: [
      [[2, 6, 4], [10, 5, 8]], [[0, 6, 7], [8, 6, 5]],
      [[2, 6, 4], [10, 5, 9]], [[0, 6, 8], [8, 4, 6]],
    ],
    features: [['Drop A', 8, 4]],
    motif: 'Two rising calls over a bed of strings',
    variations: ['The intro grows from two-note voicings to wide sevenths and arpeggios.', 'Drop B layers fast hats and a new high answer above the sub.'],
  },
  {
    id: 'fault-lines', title: 'Fault Lines', style: 'Drop variations',
    bpm: 150, key: 'D# minor', tonic: 27, signature: 6,
    form: [4, 8, 8, 16, 8, 8, 24, 4],
    patches: ['Bore', 'Flint', 'Laser', 'Metal'],
    roots: [0, 0, 6, 3], kicks: [[0, 6, 12], [0, 3, 11]], hats: [0, 2, 4, 6, 8, 10, 12, 14],
    rim: [[5, 15], [6, 13]], swing: 0.03,
    bass: [
      [[0, 2], [3, 1, 4, 'b'], [6, 1, 2, 'b'], [9, 2], [12, 2]],
      [[0, 3], [4, 3], [9, 1, 2, 'b'], [11, 1, 4, 'b'], [14, 1]],
      [[0, 2], [3, 1, 4, 'b'], [6, 1, 2, 'b'], [9, 2], [12, 2]],
      [[0, 2], [4, 2], [9, 1, 2, 'b'], [11, 1, 4, 'b'], [13, 1, 2, 'b']],
    ],
    lead: [
      [[2, 1, 7], [5, 1, 6], [10, 1, 4]], [[3, 1, 7], [6, 1, 6], [12, 2, 2]],
      [[2, 1, 6], [5, 1, 4], [10, 1, 3]], [[3, 1, 5], [6, 1, 3], [12, 2, 0]],
    ],
    motif: 'Two short cuts followed by a pair of root attacks',
    variations: ['Drop B alternates octave leaps, triplets, long tones, hockets, stutters and a reversed response.', 'The kick and backbeat keep their two-bar figure.'],
  },
  {
    id: 'relay', title: 'Relay', style: 'Drum and riff relay',
    bpm: 143, key: 'B minor', tonic: 35, signature: 2,
    form: [8, 8, 8, 16, 8, 8, 16, 8],
    patches: ['Motor', 'Rev', 'Pulse', 'Neon'],
    roots: [0, 4, 5, 3], kicks: [[0, 3, 7, 12], [0, 6, 10]], hats: [2, 4, 6, 9, 10, 14],
    rim: [[5, 11], [3, 13]], swing: 0.09,
    bass: [
      [[0, 2], [4, 2, 4, 'b'], [7, 1], [10, 4]],
      [[0, 5], [6, 1, 4, 'b'], [10, 2], [13, 1, 2, 'b']],
      [[0, 2], [4, 2, 4, 'b'], [7, 1], [10, 4]],
      [[0, 4], [6, 1, 2, 'b'], [10, 1, 4, 'b'], [12, 2]],
    ],
    lead: [
      [[2, 1, 0], [4, 2, 2], [7, 2, 4], [10, 1, 2], [12, 2, 0]],
      [[0, 3, 4], [4, 1, 6], [6, 3, 8], [10, 2, 6], [13, 2, 4]],
      [[0, 1, 5], [2, 1, 7], [4, 2, 9], [7, 2, 7], [10, 1, 5], [12, 2, 2]],
      [[0, 2, 0], [3, 1, 5], [5, 2, 7], [8, 4, 7]],
    ],
    answer: [
      [[2, 1, 7], [4, 2, 4], [7, 2, 2], [10, 1, 4], [12, 2, 7]],
      [[0, 3, 8], [4, 1, 6], [6, 3, 4], [10, 2, 6], [13, 2, 8]],
      [[0, 1, 9], [2, 1, 7], [4, 2, 5], [7, 2, 7], [10, 1, 9], [12, 2, 7]],
      [[0, 2, 5], [3, 1, 7], [5, 2, 5], [8, 4, 0]],
    ],
    features: [['Drop A', 4, 8], ['Drop B', 4, 8]],
    motif: 'Ascending broken triads with a held tonic at the turn',
    variations: ['Pulse takes eight bars in the middle of each drop.', 'The second four bars invert the opening arpeggio before the drum fill returns.'],
  },
];

const ppq = 960;
const step = ppq / 4;
const names = ['Intro', 'Verse', 'Build', 'Drop A', 'Breakdown', 'Build B', 'Drop B', 'Outro'];
const minor = degree => [0, 2, 3, 5, 7, 8, 10][degree % 7] + 12 * Math.floor(degree / 7);

function palette({ id, patches: [a, b, lead, harmony], tonic }) {
  // Program numbers are General MIDI substitutes, zero based like channels.
  const voices = [];
  function sound(key, name, role, family, kind, channel, program, pitch) {
    voices.push({ id: key, name, role, family, kind, channel, program, pitch,
      patchId: id + '/' + key });
  }
  const hit = (key, name, role, pitch, family = 'drums') =>
    sound(key, name, role, family, 'hit', 9, undefined, pitch);
  hit('kick', 'Kick', 'kick', 36);
  hit('snare', 'Snare', 'snare', 38);
  hit('rim', 'Rim', 'percussion', 37);
  if (id === 'stone-skips') hit('tom', 'Tom', 'percussion', 45);
  hit('hat', 'Hat', 'hat', 42, 'cymbals');
  hit('crash', 'Crash', 'crash', 49, 'cymbals');
  sound('sub', 'Sub', 'sub', 'bass', 'patch', 0, 38);
  sound('bass-a', a, 'bass', 'bass', 'patch', 1, 39);
  sound('bass-b', b, 'bass', 'bass', 'patch', 2, 36);
  if (id === 'fault-lines') sound('bass-c', 'Quake', 'bass', 'bass', 'patch', 10, 87);
  sound('chords', harmony, 'chord', 'melodic', 'patch', 3, 89);
  sound('lead', lead, 'lead', 'melodic', 'patch', 4, 81);
  if (id === 'cut-vowels') {
    sound('vox-ah', 'Ah', 'chop', 'melodic', 'trigger', 6, 53, tonic + 36);
    sound('vox-ee', 'Ee', 'chop', 'melodic', 'trigger', 7, 54, tonic + 39);
    sound('vox-oh', 'Oh', 'chop', 'melodic', 'trigger', 8, 52, tonic + 43);
  }
  sound('fx', 'Rise', 'fx', 'fx', 'trigger', 5, 119, tonic + 24);
  return voices;
}

// Each second drop develops a different part of the hook. The four-bar
// phrases of Fault Lines alternate on a much longer, six-phrase cycle.
function reprise(score, bar) {
  const riff = score.bass[bar % 4];
  const octave = ([t, d, degree = 0, key]) => [t, d, degree + 7, key];
  const triplets = [[0, 3], [4, 3, 2], [8, 2, 4, 'b'], [32/3, 2, 2], [40/3, 2, 0, 'b']];
  switch (score.id) {
    case 'low-lantern': return [...riff, [14, 1, 0, 'b']];
    case 'ratchet': return riff.map(([t, d, n = 0, k]) =>
      [t, d, n + (t >= 10 ? 7 : 0), k === 'b' ? 'a' : 'b']);
    case 'glass-tide': return riff.map(note => note[3] ? octave(note) : note);
    case 'stone-skips': return bar % 2 ? riff.slice(0, 2) : riff;
    case 'arc-weld': return riff.flatMap(note => note[1] >= 9
      ? [[0, 3], [4, 3, 4]] : [note]);
    case 'slip-current': return bar % 2 ? triplets : riff;
    case 'cut-vowels': return bar % 2 ? riff.slice(0, 1) : riff;
    case 'night-bloom': return [...riff, [6, 1, 7, 'b'], [8, 1, 9, 'b']];
    case 'fault-lines':
      return [
        riff.map((n, i) => i % 2 ? octave(n) : n),
        triplets,
        [[0, 12, 0, 'c'], [14, 1, 2, 'b']],
        [[2, 1, 0, 'c'], [5, 1], [7, 1, 4, 'b'], [11, 1, 4, 'c'], [14, 1]],
        [[0, 4], [6, 1, 2, 'b'], [9, 1, 2, 'c'], [10, 1, 2, 'c'], [11, 1, 2, 'c'], [12, 2]],
        riff.map(([t, d, n, k]) => [16 - t - d, d, n, k]),
      ][Math.floor(bar / 4)];
    case 'relay': return bar % 8 < 4 ? riff : riff.filter(([t]) => t < 8);
    default: throw Error('Missing reprise');
  }
}

function compose(score) {
  const { id, title, style, bpm, key, tonic, roots, swing, variations } = score;
  const voices = palette(score);
  const tracks = Object.fromEntries(voices.map(v => [v.id, []]));
  const pitches = Object.fromEntries(voices.map(v => [v.id, v.pitch]));
  let bars = 0;
  const sections = score.form.map((length, i) => {
    const start = bars;
    bars += length;
    return { name: names[i], start, end: bars };
  });
  const at = name => sections.find(s => s.name === name).start;
  const features = (score.features ?? []).map(([section, offset, length]) => {
    const start = at(section) + offset;
    return { start, end: start + length, voice: 'lead' };
  });
  const grooveBars = [];
  const vox = [
    [[2, 'ah'], [6, 'ee'], [9, 'oh']],
    [[0, 'oh'], [5, 'ee'], [11, 'ee']],
    [[2, 'ah'], [6, 'ee'], [9, 'ah']],
    [[1, 'oh'], [6, 'oh'], [12, 'ah']],
  ];

  for (const { start, end, name } of sections) {
    const intro = name === 'Intro', verse = name === 'Verse';
    const build = name.startsWith('Build'), drop = name.startsWith('Drop');
    const second = name === 'Drop B', outro = name === 'Outro';
    const breakdown = name === 'Breakdown';
    const interlude = breakdown && id === 'cut-vowels';
    for (let bar = start; bar < end; bar++) {
      const i = bar - start, remaining = end - bar, cell = i % 4;
      const final = bar === bars - 1;
      const feature = features.find(f => bar >= f.start && bar < f.end);
      const root = final ? 0 : roots[cell];
      const note = (voice, time, duration, velocity, pitch = pitches[voice]) => {
        tracks[voice].push({ tick: bar * ppq * 4 + Math.round(time * step),
          duration: Math.round(duration * step), velocity, pitch });
      };

      // Kick and snare dictate the downbeat and backbeat. Delay the lighter
      // off-grid hits independently of the anchors.
      if (drop || verse || interlude) {
        grooveBars.push(bar);
        for (const t of score.kicks[i % 2]) note('kick', t, 0.72, t ? 99 - t % 5 : drop ? 123 : 112);
        note('snare', 8, 0.77, drop ? 119 : 108);
        for (const t of score.rim[i % 2]) note('rim', t + swing, 0.33, drop ? 66 : 46);
        if (id === 'stone-skips') {
          for (const t of i % 2 ? [1, 7, 12] : [2, 6, 14]) note('snare', t + swing, 0.36, 32 + t);
          for (const t of second ? [3, 6, 10] : [4, 11, 14]) note('tom', t, 0.64, 92 - t);
        }
      }
      if (outro && i < 4) {
        note('kick', 0, 0.72, 105 - i * 7);
        note('snare', 8, 0.77, 99 - i * 7);
      }
      if (build) {
        if (remaining > 1) note('kick', 0, 0.7, 108);
        const interval = remaining > 4 ? 4 : remaining > 2 ? 2 : 1;
        for (let t = 0; t < (remaining === 1 ? 12 : 16); t += interval) {
          note('snare', t, 0.4, 52 + Math.round(58 * (i + t / 16) / (end - start)));
        }
      }
      if (drop && i % 8 === 7) {
        // A short pick-up, with a little more space before the solo.
        const cue = features.some(f => f.start === bar + 1);
        for (const t of cue ? [10, 11] : [10, 11, 13, 15]) note('snare', t, 0.46, 30 + 5 * t);
      }
      if (drop || verse || build || (intro && remaining <= 4) || (outro && remaining > 4)) {
        const hats = drop ? score.hats : verse ? [2, 6, 10, 14] : [6, 14];
        for (const t of hats) note('hat', t + (t % 2 ? swing : 0), 0.38, (t % 4 === 2 ? 78 : 49) - i % 3);
        if (second && id === 'night-bloom') {
          for (const t of [0, 4, 5, 8, 12, 13]) note('hat', t, 0.33, 53);
        }
      }
      if ((drop || breakdown || outro) && i % 8 === 0) note('crash', 0, 3.5, drop ? 99 : 70);
      if ((intro || build || breakdown) && remaining === 1) note('fx', 0, 15.94, build ? 112 : 72);

      // Fold sub pitches into a single octave. A two-beat answer in the second
      // drop leaves breathing room after the kick.
      const low = tonic + minor(root);
      const sub = low > 37 ? low - 12 : low;
      if (drop || verse || (outro && i < 4) || (build && remaining > 1) || interlude) {
        if (second && i % 2 && id !== 'arc-weld') {
          note('sub', 1, 7, 98, sub);
          note('sub', 10, 5, 96, sub);
        } else note('sub', 0, drop ? 15.5 : 11.75, drop ? 107 : 83, sub);
      }

      // Wide triads, then sevenths. Let the bass lead the first drop before
      // opening the harmony at the midpoint in rhythm-led arrangements.
      const spacious = ['glass-tide', 'night-bloom', 'relay'].includes(id);
      if (!drop || spacious || (i >= 8 && id !== 'low-lantern')) {
        const intervals = intro && i < 4 ? [0, 4] : (spacious || breakdown) ? [0, 2, 4, 6] : [0, 2, 4];
        for (const [n, degree] of intervals.entries()) {
          const offset = id === 'night-bloom' && !drop && !final ? n * 1.5 : 0;
          const len = final ? 16 : (build || (drop && !spacious)) ? 6 : 15.75;
          const pitch = tonic + 24 + minor(root + degree) + (n === 1 ? 12 : 0);
          note('chords', offset, len - offset, (drop ? 59 : 67) - 4 * n, pitch);
        }
      }
      if (drop) {
        const line = second ? reprise(score, i) : score.bass[cell];
        for (const [t, d, degree = 0, patch = 'a'] of line) {
          note('bass-' + patch, t, d, t === 0 ? 117 : patch === 'a' ? 105 : 96, tonic + 12 + minor(root + degree));
        }
      }
      if (id === 'cut-vowels' && (drop || verse)) {
        for (const [t, vowel] of vox[cell]) note('vox-' + vowel, t, 1.8, t < 6 ? 111 : 98);
        if (second && i % 2) for (const t of [14, 15]) note('vox-ah', t, 0.6, 82);
      }

      // A sparse introduction and response, full statement in the breakdown,
      // then the solo or a phrase-ending answer over the drums.
      const melody = intro ? remaining <= 4 : outro ? remaining > 4 : verse ? i % 8 < 4 :
        build ? remaining > 1 && i % 2 === 0 : breakdown ? true : feature || i % 8 === 7;
      if (melody) {
        const lift = id === 'glass-tide' && second;
        const line = score.answer && feature && bar - feature.start >= 4 ? score.answer : score.lead;
        for (const [t, d, degree] of line[cell]) {
          note('lead', t, d, (feature ? 112 : intro ? 77 : 92) - t % 7, tonic + 36 + minor(degree) + (lift ? 12 : 0));
        }
      }
    }
  }

  const start = at('Drop A');
  const motifs = [
    { name: 'Bass call', voice: 'bass-a', start, end: start + 4, repeat: start + 4 },
    { name: 'Verse tune', voice: 'lead', start: at('Verse'), end: at('Verse') + 4, repeat: at('Breakdown') },
    { name: 'Halftime kick', voice: 'kick', start, end: start + 2, repeat: start + 2 },
    { name: 'Bass answer', voice: 'bass-b', start, end: start + 4, repeat: start + 4 },
  ];
  if (id === 'cut-vowels' || id === 'stone-skips') motifs.push({
    name: score.motif, voice: id === 'cut-vowels' ? 'vox-ah' : 'rim',
    start, end: start + 4, repeat: start + 4,
  });
  const entrances = [
    { voice: 'hat', bar: at('Verse') - 4 },
    { voice: 'sub', bar: at('Verse') },
    { voice: 'bass-a', bar: start },
    { voice: 'bass-b', bar: start },
  ];
  const manifest = {
    id, title, style, bpm, key, bars, sections, voices, features, grooveBars, hook: score.motif, motifs, variations, entrances,
    meter: [4, 4], ppq, barConvention: 'zero-based, end exclusive',
    grooveAnchors: [{ voice: 'kick', beat: 1 }, { voice: 'snare', beat: 3 }],
    degreeRoots: roots, degreeConvention: 'zero-based natural minor, final bar resolves to tonic',
    soundSource: 'Named roles and General MIDI substitutes only. Trigger names describe intended one-shots.',
  };
  return { manifest, tracks, signature: score.signature };
}

function encode({ manifest: song, tracks, signature }) {
  const end = song.bars * 4 * ppq;
  function deltas(name, events) {
    const ordered = [
      { tick: 0, type: 'trackName', text: name },
      ...events.sort((a, b) => a.tick - b.tick),
      { tick: end, type: 'endOfTrack' },
    ];
    let last = 0;
    return ordered.map(({ tick, ...event }) => {
      const deltaTime = tick - last;
      if (deltaTime < 0) throw Error('Track overrun ' + name);
      last = tick;
      return { deltaTime, ...event };
    });
  }
  const conductor = deltas(song.title, [
    { tick: 0, type: 'setTempo', microsecondsPerBeat: Math.round(60000000 / song.bpm) },
    { tick: 0, type: 'timeSignature', numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 },
    { tick: 0, type: 'keySignature', key: signature, scale: 1 },
    ...song.sections.map(s => ({ tick: s.start * ppq * 4, type: 'marker', text: s.name })),
  ]);
  const parts = song.voices.map(({ name, id, channel, program }) => {
    const events = [];
    if (program !== undefined) events.push({ tick: 0, type: 'programChange', channel, programNumber: program });
    const releases = new Map();
    for (const { tick, duration, pitch, velocity } of tracks[id].sort((a, b) => a.tick - b.tick)) {
      if (duration <= 0 || (releases.get(pitch) ?? 0) > tick || !Number.isInteger(pitch)) {
        throw Error([song.title, name, pitch, tick / (4 * ppq)].join(' '));
      }
      releases.set(pitch, tick + duration);
      events.push({ tick, type: 'noteOn', channel, noteNumber: pitch, velocity },
        { tick: tick + duration, type: 'noteOff', channel, noteNumber: pitch, velocity: 0 });
    }
    if (!releases.size) throw Error('Unused track ' + name);
    return deltas(name, events);
  });
  return Buffer.from(writeMidi({ header: { format: 1, ticksPerBeat: ppq }, tracks: [conductor, ...parts] }));
}

const folder = new URL('../public/performances/', import.meta.url);
mkdirSync(folder, { recursive: true });
const save = (key, data) => writeFileSync(new URL(key, folder), data);
const json = value => JSON.stringify(value, null, 2) + '\n';
const catalog = scores.map(score => {
  const song = compose(score);
  save(score.id + '.mid', encode(song));
  save(score.id + '.json', json(song.manifest));
  console.log(score.title, song.manifest.bars, 'bars,', song.manifest.voices.length, 'tracks');
  return song.manifest;
});
save('catalog.json', json(catalog));
