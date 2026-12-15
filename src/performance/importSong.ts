import { parseMidi } from 'midi-file';
import { readMidi } from '../import/readMidi';
import { GM_DRUM_NAMES } from '../utils/gmDrumMap';
import type { Manifest, Note, Song, Sound, VoiceRole } from './types';

export function classify(id: string, name: string, drum: boolean): Sound {
  const patterns: [RegExp, VoiceRole][] = [
    [/kick|bass drum/i, 'kick'],
    [/snare|clap/i, 'snare'],
    [/hat|ride/i, 'hat'],
    [/crash|cymbal/i, 'crash'],
    [/perc|drum|rim|tom|shaker/i, 'percussion'],
    [/sub/i, 'sub'],
    [/bass|growl|wobble/i, 'bass'],
    [/chop|vox|vocal/i, 'chop'],
    [/riser|fx|impact|sweep/i, 'fx'],
    [/pad|chord|keys|string/i, 'chord'],
  ];
  const role = patterns.find(([pattern]) => pattern.test(name))?.[1] ?? (drum ? 'percussion' : 'lead');
  return { id, name, ...roleDetails(role) };
}

export function roleDetails(role: VoiceRole): Omit<Sound, 'id' | 'name'> {
  if (role === 'hat' || role === 'crash') return { role, family: 'cymbals', kind: 'hit' };
  if (['kick', 'snare', 'percussion'].includes(role)) return { role, family: 'drums', kind: 'hit' };
  if (role === 'fx') return { role, family: 'fx', kind: 'trigger' };
  if (role === 'bass' || role === 'sub') return { role, family: 'bass', kind: 'patch' };
  return { role, family: 'melodic', kind: role === 'chop' ? 'trigger' : 'patch' };
}

/** Retain the PPQ timeline, track/channel/program identity and patch pitches.
 * Only split an unlabelled GM kit into separate trigger voices by key. */
export function importSong(bytes: Uint8Array, fileName: string, hint?: Manifest): Song {
  const raw = parseMidi(bytes);
  if (!raw.header.ticksPerBeat || raw.header.format === 2)
    throw Error('Choose a synchronized PPQ MIDI file (type 0 or 1).');
  const midi = readMidi(bytes);
  const { ppq } = midi.header;
  const notes: Note[] = [];
  const voices: Sound[] = [];
  const warnings: string[] = [];
  const tempos = midi.header.tempos
    .map((t) => ({ tick: t.ticks, us: Math.round(6e7 / t.bpm) }))
    .sort((a, b) => a.tick - b.tick);
  const meters = midi.header.timeSignatures
    .map(({ ticks: tick, timeSignature: [numerator, denominator] }) => ({ tick, numerator, denominator }))
    .sort((a, b) => a.tick - b.tick);
  if (tempos[0]?.tick !== 0) tempos.unshift({ tick: 0, us: 500000 });
  if (meters[0]?.tick !== 0) meters.unshift({ tick: 0, numerator: 4, denominator: 4 });
  if (meters.some((m) => !m.numerator || !m.denominator) || tempos.some((t) => !t.us))
    throw Error('Invalid meter or tempo.');

  let length = 0;
  midi.tracks.forEach((track, i) => {
    if (!track.notes.length) return;
    const known = hint?.voices.find((v) => v.name === track.name);
    if (hint && !known) throw Error('Manifest does not match the source tracks.');
    const kit = track.channel === 9 && !known && new Set(track.notes.map((n) => n.midi)).size > 1;
    const patches = new Map<string, Sound>();
    for (const n of track.notes) {
      const id = known?.id ?? `t${i}-ch${track.channel}-p${track.instrument.number}${kit ? '-key' + n.midi : ''}`;
      if (!patches.has(id)) {
        const name = (kit && GM_DRUM_NAMES[n.midi]) || track.name || 'Track ' + (i + 1);
        const sound = known ?? classify(id, name, track.channel === 9);
        patches.set(id, sound);
        voices.push(sound);
      }
      if (n.durationTicks <= 0) throw Error('Repair zero-length notes before import.');
      notes.push({
        id: 0,
        voice: id,
        tick: n.ticks,
        duration: n.durationTicks,
        pitch: n.midi,
        velocity: Math.round(n.velocity * 127),
        channel: track.channel,
      });
      length = Math.max(length, n.ticks + n.durationTicks);
    }
    length = Math.max(length, track.endOfTrackTicks ?? 0);
  });
  if (!notes.length) throw Error('No playable notes found.');
  const events = raw.tracks.flat();
  if (
    notes.length !== events.filter((e) => e.type === 'noteOn').length ||
    notes.length !== events.filter((e) => e.type === 'noteOff').length
  )
    throw Error('Unpaired MIDI notes or a patch change during a hold.');
  if (events.some((e) => ['controller', 'pitchBend', 'channelAftertouch', 'noteAftertouch'].includes(e.type)))
    warnings.push('Controller, bend and pressure data require the original devices. Only notes are performed.');
  notes.sort((a, b) => a.tick - b.tick).forEach((n, i) => (n.id = i));
  const barTicks = [0];
  for (let tick = 0; tick < length || barTicks.length <= (hint?.bars ?? 0); ) {
    const m = meters.filter((m) => m.tick <= tick).pop()!;
    const next = meters.find((m) => m.tick > tick);
    tick = Math.min(
      next?.tick ?? Infinity,
      tick + Math.max(1, Math.round((ppq * 4 * m.numerator) / m.denominator)),
    );
    if (barTicks.length > 100000) throw Error('MIDI timeline is too long.');
    barTicks.push(tick);
  }
  const bars = barTicks.length - 1;
  const starts = new Map<number, string>([[0, 'Song']]);
  for (const marker of midi.header.meta.filter((m) => m.type === 'marker')) {
    const start = barTicks.indexOf(marker.ticks);
    if (start >= 0 && start < bars) starts.set(start, marker.text);
    else if (start < 0) warnings.push('Check off-bar marker “' + marker.text + '” on the song map.');
  }
  if (!hint) {
    warnings.push('Check inferred track roles and drum keys. Device and patch sounds are substitutes.');
    if (starts.size === 1) for (let i = 8; i < bars; i += 8) starts.set(i, 'Part ' + (1 + i / 8));
  }
  const sections = [...starts]
    .sort(([a], [b]) => a - b)
    .map(([start, name], i, all) => ({ name, start, end: all[i + 1]?.[0] ?? bars }));
  if (
    hint &&
    (hint.bars !== bars ||
      hint.sections.some(
        (s, i) => s.name !== sections[i]?.name || s.start !== sections[i].start || s.end !== sections[i].end,
      ))
  )
    throw Error('Marker boundaries do not match the manifest.');
  return {
    id: hint?.id ?? 'import',
    title: hint?.title ?? fileName.replace(/\.midi?$/i, ''),
    style: hint?.style ?? 'Imported MIDI',
    key: hint?.key ?? 'Unspecified',
    features: hint?.features ?? [],
    bpm: Math.round(6e7 / tempos[0].us),
    bars,
    ppq,
    notes,
    tempos,
    meters,
    voices,
    barTicks,
    warnings,
    sections,
  };
}
