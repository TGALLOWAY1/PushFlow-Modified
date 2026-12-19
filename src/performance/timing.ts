import type { Song } from './types';

/** MIDI uses integer microseconds per quarter. Accumulate tick × µs
 * before dividing, so playback and placement agree across tempo changes. */
function compileClock(song: Song) {
  const scale = song.ppq * 1e6;
  const points = [{ tick: 0, units: 0, us: 6e7 / (song.bpm || 120) }];
  for (const { tick, us } of song.tempos) {
    const last = points[points.length - 1];
    const units = last.units + (tick - last.tick) * last.us;
    points.push({ tick, units, us });
  }
  function segment(unit: 'tick' | 'units', at: number) {
    let lo = 0,
      hi = points.length;
    while (hi - lo > 1) {
      const m = (lo + hi) >>> 1;
      if (points[m][unit] <= at) lo = m;
      else hi = m;
    }
    return points[lo];
  }
  return {
    seconds(tick: number) {
      const p = segment('tick', tick);
      return (p.units + (tick - p.tick) * p.us) / scale;
    },
    tick(seconds: number) {
      const p = segment('units', seconds * scale);
      return p.tick + Math.floor((seconds * scale - p.units) / p.us + 1e-7);
    },
    quarter(tick: number) {
      return segment('tick', tick).us / 1e6;
    },
  };
}

// The imported tempo map is immutable throughout a Project's lifetime.
const clocks = new WeakMap<Song, ReturnType<typeof compileClock>>();
export function songClock(song: Song) {
  let clock = clocks.get(song);
  if (!clock) {
    clock = compileClock(song);
    clocks.set(song, clock);
  }
  return clock;
}

export function secondsAt(song: Song, tick: number) {
  return songClock(song).seconds(tick);
}

export function barAt(song: Song, tick: number) {
  let low = 0;
  let high = song.bars;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (song.barTicks[mid] <= tick) low = mid;
    else high = mid;
  }
  return low;
}
