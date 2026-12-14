import { songClock } from '../../performance/timing';
import type { Action, Note, Plan, Song } from '../../performance/types';
import { countInSeconds, type TransportRun } from '../audio/transportMath';

export type PlaybackMode = 'source' | 'reference' | 'practice';

interface Strike {
  time: number;
  note: Note;
  duration: number;
}
type Message = Strike | { time: number; voice: string; cutoff: number };

/** Live pads play their actual source notes, including offsets inside a slice.
 * The offset and gate both span any tempo changes the slice crosses. */
export function liveClip(song: Song, action: Action, rate: number): Strike[] {
  if (action.role === 'omit' || action.role === 'backing') return [];
  const { seconds } = songClock(song);
  const origin = seconds(action.tick);
  return action.sources.map((id) => {
    const note = song.notes[id];
    const start = seconds(note.tick);
    return { note, time: (start - origin) / rate, duration: (seconds(note.tick + note.duration) - start) / rate };
  });
}

export function playbackScore(
  plan: Plan,
  mode: PlaybackMode,
  from: number,
  to: number,
  rate: number,
  loops: boolean,
  countIn: boolean,
) {
  const { song } = plan.project;
  const clock = songClock(song);
  const { seconds } = clock;
  const messages: Message[] = [];
  const patches = new Set(song.voices.filter((v) => v.kind === 'patch').map((v) => v.id));
  const append = (note: Note) => {
    // Chase a patch already held at the practice start. Never replay an old hit.
    if (note.tick >= to || (note.tick < from && !patches.has(note.voice))) return;
    const end = note.tick + note.duration;
    if (end <= from) return;
    const time = seconds(Math.max(from, note.tick));
    const duration = (seconds(loops ? Math.min(end, to) : end) - time) / rate;
    messages.push({ note, time, duration });
  };
  if (mode === 'source') {
    song.notes.forEach(append);
  } else {
    for (const page of plan.pages) {
      for (const a of page.actions) {
        if (a.role === 'omit' || (mode === 'practice' && a.role !== 'backing')) continue;
        for (const id of a.sources) append(song.notes[id]);
      }
      for (const m of page.macros) {
        if (m.tick >= to || m.endTick <= from) continue;
        messages.push({ time: seconds(Math.max(from, m.tick)), voice: m.voice, cutoff: m.start });
        if (m.reset === 'reset' && m.endTick < to) {
          messages.push({ time: seconds(m.endTick), voice: m.voice, cutoff: 8000 });
        } else if (loops && m.reset === 'reset' && m.tick > from) {
          // A reset on the excluded end of a loop belongs to the next pass.
          messages.unshift({ time: seconds(from), voice: m.voice, cutoff: 8000 });
        }
      }
    }
  }
  messages.sort((a, b) => a.time - b.time);
  const hits = messages.map((m, i) => ({ time: m.time, soundId: String(i) }));
  let meter = { numerator: 4, denominator: 4 };
  for (const change of song.meters) if (change.tick <= from) meter = change;
  const clicks = countIn
    ? {
        beats: meter.numerator,
        beatClock: (clock.quarter(from) * 4) / meter.denominator / rate,
      }
    : undefined;

  return {
    clock,
    messages,
    material: { hits, hitsOn: true, clicksOn: false, tempo: song.bpm },
    run(startClock: number): TransportRun {
      return {
        startPos: seconds(from),
        rate,
        region: { start: seconds(from), end: seconds(to), loops },
        anchorClock: startClock + countInSeconds(clicks),
        countIn: clicks,
      };
    },
  };
}
