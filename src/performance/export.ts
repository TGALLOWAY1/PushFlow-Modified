import { strToU8, zipSync } from 'fflate';
import { type MidiEvent, writeMidi } from 'midi-file';
import { guide } from './guide';
import type { Action, Page, Plan, Song } from './types';

type Timed = [number, MidiEvent];
function track(data: Timed[], start: number, end: number) {
  let previous = start;
  const events = data
    .sort(([a], [b]) => a - b)
    .map(([tick, event]) => {
      event.deltaTime = tick - previous;
      previous = tick;
      return event;
    });
  events.push({ type: 'endOfTrack', deltaTime: Math.max(0, end - previous) });
  return events;
}

function metadata(song: Song, version: string, start: number, end: number) {
  const events: Timed[] = [[start, { type: 'text', text: 'PushFlow ' + version, deltaTime: 0 }]];
  for (const [i, t] of song.tempos.entries()) {
    if (t.tick < end && (song.tempos[i + 1]?.tick ?? Infinity) > start)
      events.push([Math.max(start, t.tick), { type: 'setTempo', microsecondsPerBeat: t.us, deltaTime: 0 }]);
  }
  for (const [i, m] of song.meters.entries()) {
    if (m.tick < end && (song.meters[i + 1]?.tick ?? Infinity) > start)
      events.push([
        Math.max(start, m.tick),
        {
          type: 'timeSignature',
          numerator: m.numerator,
          denominator: m.denominator,
          metronome: 24,
          thirtyseconds: 8,
          deltaTime: 0,
        },
      ]);
  }
  for (const s of song.sections) {
    const tick = song.barTicks[s.start];
    if (tick >= start && tick < end) events.push([tick, { type: 'marker', text: s.name, deltaTime: 0 }]);
  }
  return track(events, start, end);
}

/** The physical key goes to the rack. The instrument route emits its pitched note. */
export function performanceMidi(plan: Plan, actions: Action[], page?: Page) {
  const { song } = plan.project;
  const start = song.barTicks[page?.start ?? 0],
    end = song.barTicks[page?.end ?? song.bars];
  const tracks = [metadata(song, plan.version, start, end)];
  for (const v of song.voices) {
    const data: Timed[] = [[start, { type: 'trackName', text: v.id, deltaTime: 0 }]];
    for (const a of actions) {
      if (a.voice !== v.id || a.role === 'omit') continue;
      const { pitch, channel } = song.notes[a.sources[0]];
      const noteNumber = a.role === 'pad' || a.role === 'phrase' ? a.pad : pitch;
      if (noteNumber === undefined) throw Error('Missing destination for ' + v.name);
      data.push(
        [a.tick, { type: 'noteOn', noteNumber, velocity: a.velocity, channel, deltaTime: 0 }],
        [a.tick + a.duration, { type: 'noteOff', noteNumber, velocity: 0, channel, deltaTime: 0 }],
      );
    }
    if (data.length > 1) tracks.push(track(data, start, end));
  }
  return new Uint8Array(
    writeMidi({ header: { format: 1, numTracks: tracks.length, ticksPerBeat: song.ppq }, tracks }),
  );
}

export function packageFiles(plan: Plan, builtVersion: string) {
  if (builtVersion !== plan.version) throw Error('Rebuild changed sections before export.');
  for (const page of plan.pages) {
    const conflict = page.metrics.conflicts.find((c) => c.reason.includes('already in use'));
    if (conflict)
      throw Error(
        page.name +
          ' · ' +
          conflict.reason +
          ' at tick ' +
          conflict.tick +
          '. Reassign or simplify before export.',
      );
  }
  const { song } = plan.project;
  const files: Record<string, Uint8Array> = {
    'plan.json': strToU8(JSON.stringify(plan)),
    'README.txt': strToU8(`PushFlow performance ${plan.version} • ${song.title}
Reopen plan.json in the Performance Gallery. The source note data and configured substitute synth are self-contained in PushFlow.
MIDI 36 = C1, 60 = C3. Use each bank's mapping.json with that bank's performance MIDI.
performance.mid is the manual guide. Play only backing.mid behind a human performance.
reference.mid combines the two for rehearsal. Do not play it alongside backing or manual input.
Tracks are alternative isolated views of the same notes. Section clips start locally at zero.
Instrument keys emit their indicated pitches. Pad and phrase triggers require the timed clip lookup in plan.json.
Each action lists indices into project.song.notes. Replay those events at note.tick minus action.tick with their own pitch, duration and velocity.
Bank and track changes are automatic in PushFlow playback. No external hardware switches, samples or Live devices are embedded.
Review page.issues and metrics.conflicts before performing. This package is not a Live Set.
`),
  };
  function render(actions: Action[], page?: Page) {
    const prefix = page ? page.bank + '/' : '';
    const retained = actions.filter((a) => a.role !== 'omit');
    files[prefix + 'performance.mid'] = performanceMidi(
      plan,
      retained.filter((a) => a.role !== 'backing'),
      page,
    );
    files[prefix + 'backing.mid'] = performanceMidi(
      plan,
      retained.filter((a) => a.role === 'backing'),
      page,
    );
    for (const id of new Set(retained.map((a) => a.voice))) {
      if (!/^[\w-]+$/.test(id)) throw Error('Invalid track identifier.');
      files[prefix + 'tracks/' + id + '.mid'] = performanceMidi(
        plan,
        retained.filter((a) => a.voice === id),
        page,
      );
    }
    if (!page) files['reference.mid'] = performanceMidi(plan, retained);
  }
  render(plan.pages.flatMap((p) => p.actions));
  for (const page of plan.pages) {
    render(page.actions, page);
    files[page.bank + '/mapping.json'] = strToU8(
      JSON.stringify(
        {
          version: plan.version,
          revision: page.version,
          bank: page.bank,
          pads: page.pads,
          cues: page.cues,
          macros: page.macros,
        },
        null,
        2,
      ),
    );
    files[page.bank + '/guide.svg'] = strToU8(guide(plan, page));
  }
  return files;
}

export function archive(plan: Plan, builtVersion: string) {
  return zipSync(packageFiles(plan, builtVersion), { level: 5 });
}
