import { describe, expect, it } from 'vitest';
import { place } from '../../src/performance/placement';
import type { Action, Edits, Page, Song } from '../../src/performance/types';

const edits: Edits = { locks: {}, positions: {}, names: {} };
const song: Song = {
  id: 'test',
  title: 'Test',
  style: '',
  bpm: 120,
  key: '',
  bars: 4,
  ppq: 1000,
  sections: [{ name: 'Test', start: 0, end: 4 }],
  features: [],
  warnings: [],
  barTicks: [0, 4000, 8000, 12000, 16000],
  tempos: [
    { tick: 0, us: 500000 },
    { tick: 8000, us: 250000 },
  ],
  meters: [{ tick: 0, numerator: 4, denominator: 4 }],
  voices: [
    { id: 'kick', name: 'Kick', role: 'kick', family: 'drums', kind: 'hit' },
    { id: 'snare', name: 'Snare', role: 'snare', family: 'drums', kind: 'hit' },
    { id: 'hat', name: 'Hat', role: 'hat', family: 'cymbals', kind: 'hit' },
    { id: 'bass', name: 'Bass', role: 'bass', family: 'bass', kind: 'patch' },
    { id: 'lead', name: 'Lead', role: 'lead', family: 'melodic', kind: 'patch' },
  ],
  notes: Array.from({ length: 12 }, (_, i) => ({
    id: i,
    voice: 'lead',
    tick: 0,
    duration: 1000,
    pitch: 60 + i,
    velocity: 100,
    channel: 0,
  })),
};
function hit(voice: string, tick: number, pitch?: number): Action {
  return {
    id: tick,
    role: pitch == null ? 'pad' : 'instrument',
    voice,
    tick,
    duration: 1000,
    velocity: 100,
    sources: [pitch ?? 0],
    reason: '',
    key: pitch == null ? voice : voice + pitch,
    held: pitch != null,
  };
}
function page(actions: Action[]): Page {
  return {
    ...place(song, actions, edits),
    actions,
    start: 0,
    end: 1,
    name: 'Test',
    bank: '1',
    version: '1',
    cues: [],
    macros: [],
    issues: [],
  };
}

describe('sequence placement', () => {
  it('maps a real manual sequence to two hands and stable drum anchors', () => {
    const make = () => [
      hit('hat', 0),
      hit('kick', 0),
      hit('bass', 0),
      hit('hat', 500),
      hit('bass', 800),
      hit('snare', 1000),
      hit('hat', 1000),
      hit('hat', 1500),
      hit('kick', 2000),
    ];
    const a = make();
    const result = place(song, a, edits);
    expect(place(song, make(), edits)).toEqual(result);
    expect(result.metrics.conflicts).toEqual([]);
    expect(result.metrics.cost).toBeLessThan(result.baseline.cost);
    expect(result.metrics.active).toBe(4);
    expect(a[1]).toMatchObject({ pad: 51, finger: 'L2' });
    expect(a[5]).toMatchObject({ pad: 50, finger: 'L3' });
    expect(a[2].finger).toMatch(/^R[23]$/);
    expect(new Set(a.slice(0, 3).map((h) => h.finger)).size).toBe(3);
    const next = place(song, [hit('kick', 4000), hit('snare', 4500)], edits, page(a));
    expect(next.metrics.anchorRelocations).toBe(0);
    expect(next.metrics.left).toBe(1);
  });

  it('respects moved positions, names and locks in both subjects', () => {
    const manual = { locks: { kick: 36 }, positions: { snare: 99 }, names: { kick: 'Thud' } };
    const result = place(song, [hit('kick', 0), hit('snare', 1000)], manual);
    for (const pads of [result.pads, result.baselinePads]) {
      expect(pads[0]).toMatchObject({ note: 36, name: 'Thud', locked: true });
      expect(pads[1]).toMatchObject({ note: 99, locked: false });
    }
    expect(() =>
      place(song, [hit('kick', 0), hit('snare', 1000)], { ...manual, positions: { snare: 36 } }),
    ).toThrow(/duplicated/);
  });

  it('extends strict grip checks through held releases, but never through one-shot tails', () => {
    const first = page([hit('lead', 3500, 0)]);
    expect(first.pads[0]).toMatchObject({ pitch: 60, name: 'C3' });
    const freeBank = place(song, [hit('lead', 4000, 0)], edits, first);
    expect(freeBank.metrics.conflicts).toEqual([]);
    expect(freeBank.pads[0].note).not.toBe(first.pads[0].note);
    expect(freeBank.pads[0].finger).not.toBe(first.pads[0].finger);
    const samePad = { ...edits, locks: { lead0: first.pads[0].note } };
    const held = place(song, [hit('lead', 4000, 0)], samePad, first);
    expect(held.metrics.conflicts[0]).toMatchObject({
      tick: 4000,
      reason: expect.stringMatching(/already in use/),
    });
    const released = place(song, [hit('lead', 4500, 0)], samePad, first);
    expect(released.metrics.conflicts).toEqual([]);
    expect(released.metrics.difficult[0]).toMatchObject({ gapMs: 0 });
    const free = place(song, [hit('kick', 0), hit('kick', 500)], edits);
    expect(free.metrics.conflicts).toEqual([]);
    expect(free.metrics.difficult).toEqual([]);
  });

  it('measures fast retriggers across tempo changes and keeps hard conflicts separate', () => {
    const result = place(song, [hit('kick', 7900), hit('kick', 8100)], edits);
    expect(result.metrics.difficult).toEqual([expect.objectContaining({ tick: 8100, gapMs: 75 })]);
    expect(result.metrics.conflicts).toEqual([]);
    const impossible = place(
      song,
      Array.from({ length: 11 }, (_, i) => hit('lead', 0, i)),
      edits,
    );
    expect(impossible.metrics.conflicts.length).toBeGreaterThan(0);
    expect(impossible.metrics.active).toBe(11);
  });

  it('distinguishes a roll clip from the same voice played one hit at a time', () => {
    const roll: Action = { ...hit('snare', 1000), key: 'phrase/snare', role: 'phrase', sources: [1, 2, 3] };
    const result = place(song, [hit('snare', 0), roll, hit('snare', 2000)], edits);
    expect(result.pads[0]).toMatchObject({ name: 'Snare', note: 50, finger: 'L3' });
    expect(result.pads[1]).toMatchObject({ name: 'Roll', role: 'phrase', voice: 'snare' });
    expect(roll.pad).not.toBe(50);
    expect(roll.sources).toEqual([1, 2, 3]);
  });

  it('assesses simultaneous demands in the engine window and honors custom speed thresholds', () => {
    const together = [hit('kick', 0), hit('snare', 35)];
    const chord = place(song, together, edits);
    expect(together[0].finger).not.toBe(together[1].finger);
    expect(chord.metrics.left).toBe(0);
    const consecutive = [hit('kick', 0), hit('snare', 400)];
    const fixed = { ...edits, locks: { kick: 36, snare: 37 } };
    const fast = place(song, consecutive, fixed, undefined, { comfortableSpeed: 4, maximumSpeed: 6 });
    expect(fast.metrics.difficult).toContainEqual(expect.objectContaining({ gapMs: 200, from: 36, to: 37 }));
    expect(fast.metrics.conflicts).toEqual([]);
    const tooFast = place(song, consecutive, fixed, undefined, { comfortableSpeed: 2, maximumSpeed: 4 });
    expect(tooFast.metrics.conflicts).toContainEqual(expect.objectContaining({ gapMs: 200, from: 36, to: 37 }));
  });

  it('keeps independent instrument patches distinct even on a unison', () => {
    const actions = [hit('bass', 0, 0), hit('lead', 0, 0)];
    const result = place(song, actions, edits);
    expect(result.pads.map((p) => p.pitch)).toEqual([60, 60]);
    expect(result.pads.map((p) => p.voice)).toEqual(['bass', 'lead']);
    expect(actions[0].pad).not.toBe(actions[1].pad);
    expect(actions[0].finger).not.toBe(actions[1].finger);
    expect(result.metrics.conflicts).toEqual([]);
  });

  it('never counts automatic backing as a manual trigger', () => {
    const backing: Action = { ...hit('hat', 0), key: undefined, role: 'backing' };
    const result = place(song, [backing], edits);
    expect(result.pads).toEqual([]);
    expect(result.metrics).toEqual(result.baseline);
    expect(result.metrics.cost).toBe(0);
    expect(backing.pad).toBeUndefined();
  });
});
