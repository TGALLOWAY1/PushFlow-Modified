import { songClock } from '../../src/performance/timing';
import { describe, expect, it } from 'vitest';
import { liveClip, playbackScore } from '../../src/ui/performance/playbackScore';
import { LookaheadScheduler } from '../../src/ui/audio/lookaheadScheduler';
import type { Action, Plan, Song } from '../../src/performance/types';

const song = {
  bpm: 120,
  ppq: 960,
  tempos: [
    { tick: 0, us: 500000 },
    { tick: 960, us: 1000000 },
  ],
  meters: [{ tick: 0, numerator: 4, denominator: 4 }],
  voices: [
    { id: 'kick', kind: 'hit' },
    { id: 'lead', kind: 'patch' },
  ],
  notes: [
    { id: 0, voice: 'kick', tick: 120, duration: 120, velocity: 100 },
    { id: 1, voice: 'lead', tick: 720, duration: 480, velocity: 88 },
    { id: 2, voice: 'kick', tick: 720, duration: 120, velocity: 64 },
    { id: 3, voice: 'kick', tick: 960, duration: 120, velocity: 60 },
    { id: 4, voice: 'kick', tick: 1680, duration: 120, velocity: 122 },
  ],
} as Song;
const phrase = { role: 'phrase', tick: 0, sources: [0, 2, 3] } as Action;
const plan = {
  project: { song },
  pages: [
    {
      actions: [phrase, { role: 'backing', sources: [1] }, { role: 'omit', sources: [4] }],
      macros: [{ voice: 'lead', start: 2200, tick: 480, endTick: 1440, reset: 'reset' }],
    },
  ],
} as Plan;

describe('performance rehearsal', () => {
  it('keeps PPQ positions exact across a tempo change and a count-in', () => {
    const { tick, seconds } = songClock(song);
    for (const t of [0, 479, 960, 1234, 1920]) expect(tick(seconds(t))).toBe(t);
    const { run } = playbackScore(plan, 'source', 960, 1920, 0.5, false, true);
    expect(run(0).anchorClock).toBe(8);
    expect(run(0).region).toEqual({ start: 0.5, end: 1.5, loops: false });
  });

  it('replays leading rests, individual velocities and offbeats inside a triggered clip', () => {
    const clip = liveClip(song, phrase, 0.5);
    expect(clip.map((n) => [n.time, n.duration, n.note.velocity])).toEqual([
      [0.125, 0.125, 100],
      [0.75, 0.125, 64],
      [1, 0.25, 60],
    ]);
    for (const a of plan.pages[0].actions.slice(1)) expect(liveClip(song, a, 1)).toEqual([]);
  });

  it('auditions the source, expands approved events once, and leaves only backing for practice', () => {
    const score = (mode: 'source' | 'reference' | 'practice') =>
      playbackScore(plan, mode, 0, 1920, 1, false, false).messages;
    const ids = (mode: 'source' | 'reference' | 'practice') =>
      score(mode).flatMap((m) => ('note' in m ? [m.note.id] : []));
    expect(ids('source')).toEqual([0, 1, 2, 3, 4]);
    expect(ids('reference')).toEqual([0, 2, 1, 3]);
    expect(ids('practice')).toEqual([1]);
    expect(score('practice')).toEqual([
      { time: 0.25, voice: 'lead', cutoff: 2200 },
      { time: 0.375, note: song.notes[1], duration: 0.375 },
      { time: 1, voice: 'lead', cutoff: 8000 },
    ]);
  });

  it('chases a sounding patch at loop start without retriggering earlier one-shots', () => {
    const score = playbackScore(plan, 'reference', 960, 1440, 0.5, true, true);
    const hits: [number, number][] = [];
    const clicks: number[] = [];
    const scheduler = new LookaheadScheduler(
      {
        hit(id, at) {
          const event = score.messages[Number(id)];
          if ('note' in event) hits.push([event.note.id, at]);
        },
        click(at) {
          clicks.push(at);
        },
      },
      score.material,
    );
    scheduler.start(score.run(0));
    for (let i = 0; i < 390; i++) scheduler.tick(i / 40);
    expect(clicks).toEqual([0, 2, 4, 6]);
    expect(hits).toEqual([
      [3, 8],
      [1, 8],
      [3, 9],
      [1, 9],
    ]);
  });
});
