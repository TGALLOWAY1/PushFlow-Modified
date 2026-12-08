/**
 * "Place as in Drum Rack": Push's 64-pad note map, and the plan that puts each
 * unplaced Sound on the pad its imported note plays. Pitch chooses a pad here
 * and nowhere else, and only when the user asks (invariants 5 and 7).
 */

import { describe, it, expect } from 'vitest';
import { drumRackNoteAt, drumRackPadForNote, drumRackWindowFor } from '../../../src/engine/surface/drumRackPads';
import { drumRackPlacementSummary, planDrumRackPlacement } from '../../../src/engine/mapping/drumRackPlacement';
import { drumRackPlacementFor, projectReducer, type ProjectState } from '../../../src/ui/state/projectState';
import { importTestMidi1 } from '../../helpers/testMidi1';

describe('Push 64-pad Drum Rack note map', () => {
  it('runs in four 4×4 blocks, the bottom-left one being the 16-pad view', () => {
    // Bottom-left block: C1 (36) to D#2 (51), four to a row.
    expect(drumRackNoteAt(0, 0)).toBe(36);
    expect(drumRackNoteAt(0, 3)).toBe(39);
    expect(drumRackNoteAt(1, 0)).toBe(40);
    expect(drumRackNoteAt(3, 3)).toBe(51);
    // Then the block above it, then the two on the right.
    expect(drumRackNoteAt(4, 0)).toBe(52);
    expect(drumRackNoteAt(7, 3)).toBe(67);
    expect(drumRackNoteAt(0, 4)).toBe(68);
    expect(drumRackNoteAt(3, 7)).toBe(83);
    expect(drumRackNoteAt(4, 4)).toBe(84);
    expect(drumRackNoteAt(7, 7)).toBe(99);
  });

  it('gives every pad its own note, and finds the pad again from the note', () => {
    const notes = new Set<number>();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const note = drumRackNoteAt(row, col);
        notes.add(note);
        expect(drumRackPadForNote(note)).toEqual({ row, col });
      }
    }
    expect([...notes].sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => 36 + i));
  });

  it('has no pad for a note off the 64 pads', () => {
    expect(drumRackPadForNote(35)).toBeNull();
    expect(drumRackPadForNote(100)).toBeNull();
  });

  it('keeps Push\'s default C1 window when the notes fit it, and otherwise scrolls to the lowest note\'s row', () => {
    expect(drumRackWindowFor([])).toBe(36);
    expect(drumRackWindowFor([36, 51, 99])).toBe(36);
    // TEST MIDI 1 is written at the bottom of the rack.
    expect(drumRackWindowFor([0, 1, 4, 5, 12, 13, 14])).toBe(0);
    expect(drumRackWindowFor([30, 50])).toBe(28);
    // The rack stops at note 127, so the highest window starts on 64.
    expect(drumRackWindowFor([100, 127])).toBe(64);
  });
});

describe('planDrumRackPlacement', () => {
  const sound = (id: string, note: number | null) => ({ id, originalMidiNote: note });

  it('puts each unplaced Sound on the pad its note plays', () => {
    const plan = planDrumRackPlacement([sound('kick', 36), sound('snare', 38), sound('crash', 49)], {});
    expect(plan.placements.map(p => [p.sound.id, p.padKey])).toEqual([['kick', '0,0'], ['snare', '0,2'], ['crash', '3,1']]);
    expect(plan.offGrid).toEqual([]);
    expect(plan.padTaken).toEqual([]);
    expect(drumRackPlacementSummary(plan)).toBe('Placed 3 Sounds on their Drum Rack pads');
  });

  it('never moves a placed Sound or covers a taken pad, and says what it left', () => {
    const plan = planDrumRackPlacement(
      [sound('kick', 36), sound('placed', 40), sound('snare', 38), sound('kick-2', 36), sound('high', 110), sound('none', null)],
      { '0,2': { id: 'other' }, '5,5': { id: 'placed' } },
    );
    expect(plan.placements.map(p => [p.sound.id, p.padKey])).toEqual([['kick', '0,0']]);
    // The snare's pad holds another Sound; the second Sound on note 36 lost to the first.
    expect(plan.padTaken.map(s => s.id)).toEqual(['snare', 'kick-2']);
    expect(plan.bottomLeftNote).toBe(36);
    expect(plan.offGrid.map(s => s.id)).toEqual(['high', 'none']);
    expect(drumRackPlacementSummary(plan)).toBe(
      'Placed 1 Sound on its Drum Rack pad · 4 Sounds stay unplaced (2 outside C1–D#6, 2 on a pad that is already taken)',
    );
  });
});

describe('PLACE_AS_IN_DRUM_RACK', () => {
  const pads = (state: ProjectState) => (state.workingLayout ?? state.activeLayout).padToVoice;

  it('import places nothing; the action puts every TEST MIDI 1 Sound on its note\'s pad as a Working/Test Layout', async () => {
    const imported = await importTestMidi1();
    expect(Object.keys(pads(imported))).toHaveLength(0);
    expect(imported.instrumentConfig.bottomLeftNote).toBe(36);

    const placed = projectReducer(imported, { type: 'PLACE_AS_IN_DRUM_RACK' });
    expect(placed.workingLayout?.role).toBe('working');
    expect(placed.workingLayout?.provenance).toBe('drum-rack');
    expect(placed.analysisStale).toBe(true);
    // The Active Layout is untouched: this is a draft to edit, discard or promote.
    expect(Object.keys(placed.activeLayout.padToVoice)).toHaveLength(0);

    // TEST MIDI 1's notes (0–14) sit below Push's default window, so the rack is shown scrolled to C-2.
    const byNote = Object.fromEntries(Object.entries(pads(placed)).map(([key, voice]) => [voice.originalMidiNote, key]));
    expect(byNote).toEqual({ 0: '0,0', 1: '0,1', 4: '1,0', 5: '1,1', 12: '3,0', 13: '3,1', 14: '3,2' });
    for (const [key, voice] of Object.entries(pads(placed))) {
      const [row, col] = key.split(',').map(Number);
      expect(drumRackNoteAt(row!, col!, 0)).toBe(voice.originalMidiNote);
      expect(imported.soundStreams.find(s => s.id === voice.id)?.originalMidiNote).toBe(voice.originalMidiNote);
    }
    expect(drumRackPlacementSummary(drumRackPlacementFor(imported)))
      .toBe('Placed 7 Sounds on their Drum Rack pads, with the rack scrolled to C-2 bottom-left');
    // The instrument's own bottom-left note is never touched (invariant 5).
    expect(placed.instrumentConfig.bottomLeftNote).toBe(36);
  });

  it('leaves placed Sounds and excluded Sounds alone, and does nothing when nothing is left to place', async () => {
    const imported = await importTestMidi1();
    const [first, second] = imported.soundStreams;
    // The user put the first Sound somewhere of their own, and left the second out of the analysis.
    const ownPad = '7,7';
    let state = projectReducer(imported, { type: 'ASSIGN_VOICE_TO_PAD', payload: { padKey: ownPad, stream: first! } });
    state = projectReducer(state, { type: 'SET_SOUND_EXCLUDED', payload: { soundId: second!.id, excluded: true } });

    const plan = drumRackPlacementFor(state);
    expect(plan.placements.map(p => p.sound.id)).not.toContain(first!.id);
    expect(plan.placements.map(p => p.sound.id)).not.toContain(second!.id);

    const placed = projectReducer(state, { type: 'PLACE_AS_IN_DRUM_RACK' });
    expect(pads(placed)[ownPad]?.id).toBe(first!.id);
    expect(Object.values(pads(placed)).filter(v => v.id === first!.id)).toHaveLength(1);
    expect(Object.values(pads(placed)).some(v => v.id === second!.id)).toBe(false);
    expect(Object.keys(pads(placed))).toHaveLength(imported.soundStreams.length - 1);

    // A second click has nothing to place and changes nothing.
    expect(projectReducer(placed, { type: 'PLACE_AS_IN_DRUM_RACK' })).toBe(placed);
  });
});
