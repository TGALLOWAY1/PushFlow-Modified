import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseMidi, writeMidi } from 'midi-file';
import { importSong } from '../../src/performance/importSong';
import { arrange } from '../../src/performance/planner';
import {
  clearRange,
  editPad,
  editRange,
  mergeSection,
  projectFor,
  propose,
  setPreset,
  settingsAt,
  splitSection,
} from '../../src/performance/project';
import { packageFiles, performanceMidi } from '../../src/performance/export';
import { padNotes } from '../../src/performance/guide';
import { secondsAt } from '../../src/performance/timing';

const path = 'public/performances/relay';
const song = importSong(
  readFileSync(path + '.mid'),
  'relay.mid',
  JSON.parse(readFileSync(path + '.json', 'utf8')),
);
const base = projectFor(song);
const plan = arrange(base);
const drop = plan.pages[3];

test('guide and gallery use the Push 3 Drum Rack quadrants from the top row down', () => {
  expect(new Set(padNotes).size).toBe(64);
  expect(padNotes.slice(0, 8)).toEqual([64, 65, 66, 67, 96, 97, 98, 99]);
  expect(padNotes.slice(32, 40)).toEqual([48, 49, 50, 51, 80, 81, 82, 83]);
  expect(padNotes.slice(-8)).toEqual([36, 37, 38, 39, 68, 69, 70, 71]);
});

test('scope locks survive a local proposal, complexity changes and undo without rewriting source', () => {
  const locked = editRange(base, { start: 24, end: 26, locked: true, settings: {} });
  const next = propose(locked, { start: 24, end: 40 }, 'Simplify this drop but keep the bass live');
  expect(settingsAt(next, 24).settings).toEqual(base.settings);
  expect(settingsAt(next, 26).settings.preset).toBe('Simple');
  expect(settingsAt(next, 26).settings.roles['bass-a']).toBe('pad');
  expect(settingsAt(next, 40).settings).toEqual(base.settings);
  expect(settingsAt(setPreset(next, 'Expressive'), 24).settings).toEqual(base.settings);
  expect(arrange(next, plan).project.song).toBe(song);
  expect(clearRange(clearRange(next, drop), drop, true)).toEqual(base);
});

test('local omission is explicit, while protected material stays live and grouped notes retain their release', () => {
  const local = editRange(setPreset(base, 'Simple'), {
    start: 24,
    end: 25,
    protect: ['bass-a'],
    settings: { roles: { hat: 'omit' } },
  });
  const page = arrange(local).pages[3];
  expect(page.actions.some((a) => a.voice === 'hat' && a.role === 'omit')).toBe(true);
  expect(page.actions.filter((a) => a.role === 'omit').every((a) => a.tick < song.barTicks[25])).toBe(true);
  expect(page.actions.some((a) => a.voice === 'bass-a' && a.role === 'pad' && a.held)).toBe(true);
  const clip = page.actions.find((a) => a.role === 'phrase' && a.sources.length > 1)!;
  expect(clip.duration).toBe(song.ppq * 2);
  expect(song.notes[clip.sources[1]].tick).toBeGreaterThan(clip.tick);
});

test('a swap is reflected in the new bank and guide, locks block swaps, stale revisions cannot be exported', () => {
  const old = drop.pads.find((p) => p.voice === 'kick')!;
  const dest = drop.pads.find((p) => p.voice === 'snare')!;
  const swapped = editPad(base, drop, old.key, { to: dest.note });
  const next = arrange(swapped, plan);
  expect(next.pages[2]).toBe(plan.pages[2]);
  expect(next.pages[3]).not.toBe(drop);
  expect(() => packageFiles(next, plan.version)).toThrow(/Rebuild/);
  const files = packageFiles(next, next.version);
  const track = parseMidi(files['B04/tracks/kick.mid']);
  const on = track.tracks.flat().find((e) => e.type === 'noteOn');
  expect(on).toMatchObject({ noteNumber: dest.note });
  expect(new TextDecoder().decode(files['B04/guide.svg'])).toContain(
    'data-note="' + dest.note + '" data-key="' + old.key + '"',
  );
  const locked = editPad(swapped, next.pages[3], old.key, { lock: true });
  const again = arrange(setPreset(locked, 'Expressive'));
  expect(again.pages[3].pads.find((p) => p.key === old.key)).toMatchObject({ note: dest.note, locked: true });
  expect(() => editPad(locked, again.pages[3], old.key, { to: 36 })).toThrow(/Unlock/);
  const split = splitSection(locked, 24, 28);
  expect(split.edits[28].locks).toEqual(locked.edits[24].locks);
  expect(mergeSection(split, 24)).toEqual(locked);
});

test('same pitch on different tracks, multiple pitches on a patch, tempo and meter changes round trip', () => {
  const bytes = new Uint8Array(
    writeMidi({
      header: { format: 1, numTracks: 3, ticksPerBeat: 480 },
      tracks: [
        [
          { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 },
          {
            deltaTime: 1920,
            type: 'timeSignature',
            numerator: 3,
            denominator: 4,
            metronome: 24,
            thirtyseconds: 8,
          },
          { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 400000 },
          { type: 'endOfTrack', deltaTime: 1440 },
        ],
        ...['Chord', 'Sub'].map((text, channel) => [
          { type: 'trackName' as const, text, deltaTime: 0 },
          ...[60, 62].flatMap((noteNumber) => [
            { type: 'noteOn' as const, channel, noteNumber, velocity: 103, deltaTime: 0 },
            { type: 'noteOff' as const, channel, noteNumber, velocity: 0, deltaTime: 1920 },
          ]),
          { type: 'endOfTrack' as const, deltaTime: 0 },
        ]),
      ],
    }),
  );
  const input = importSong(bytes, 'changes.mid');
  expect(input.barTicks).toEqual([0, 1920, 3360, 4800]);
  expect(secondsAt(input, 3360)).toBeCloseTo(3.2);
  expect(input.voices).toHaveLength(2);
  expect(input.notes[0].voice).not.toBe(input.notes[1].voice);
  expect(input.notes[0].voice).toBe(input.notes[2].voice);
  const arranged = arrange(projectFor(input));
  const roundtrip = importSong(performanceMidi(arranged, arranged.pages[0].actions), 'out.mid');
  expect(roundtrip.tempos).toEqual(input.tempos);
  expect(roundtrip.meters).toEqual(input.meters);
  expect(roundtrip.notes).toEqual(input.notes);
});

test('locks keep physical anchors across hit and phrase roles, and discarded changes stay discarded', () => {
  const p = editPad(base, drop, 'pad/kick', { lock: true });
  const simplest = arrange(setPreset(p, 'Simple'));
  const page = simplest.pages[3];
  expect(page.pads.find((p) => p.key === 'phrase/kick')).toMatchObject({ note: 51, locked: true });
  expect(editPad(simplest.project, page, 'phrase/kick', { lock: false }).edits[24].locks).toEqual({});
  const locked = editRange(base, { start: 26, end: 28, settings: {}, locked: true });
  const proposal = propose(locked, { start: 24, end: 32 }, 'Simplify');
  expect(settingsAt(clearRange(proposal, drop, true), 27).settings.preset).toBe('Hybrid');
});

test('unresolved same-finger collisions cannot be published', () => {
  const crowded = {
    ...drop,
    metrics: { ...drop.metrics, conflicts: [{ tick: 10, reason: 'R2 already in use' }] },
  };
  expect(() => packageFiles({ ...plan, pages: [crowded] }, plan.version)).toThrow(/Reassign or simplify/);
});
