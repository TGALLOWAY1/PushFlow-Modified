/**
 * "Place as in Drum Rack": where each unplaced Sound would go if it sat on the
 * pad that plays its imported MIDI note in Push's 64-pad Drum Rack layout.
 *
 * This is the one place a Sound's pitch chooses a Grid Position, and it runs
 * only when the user asks for it (invariants 5 and 7). It plans; the reducer
 * applies. A placed Sound is never moved and a taken pad is never covered, so
 * locks hold.
 */

import { padKey } from '../../types/padGrid';
import { midiNoteToName } from '../../utils/midiNotes';
import { DRUM_RACK_BOTTOM_LEFT_NOTE, drumRackPadForNote, drumRackWindowFor } from '../surface/drumRackPads';

export interface DrumRackPlacementPlan<S> {
  /**
   * The note on the bottom-left pad: Push's default C1 (36) when every Sound's
   * note is on that window, otherwise the window scrolled to the lowest note.
   */
  bottomLeftNote: number;
  /** Unplaced Sounds and the free pad each one's note plays. */
  placements: Array<{ padKey: string; sound: S }>;
  /** Unplaced Sounds whose note is not on the 64 pads. */
  offGrid: S[];
  /** Unplaced Sounds whose pad already holds a Sound (or an earlier Sound with the same note). */
  padTaken: S[];
}

/**
 * @param sounds the Sounds in scope, placed or not: together they choose the window.
 * @param defaultBottomLeftNote the instrument's bottom-left note (36 unless the user changed it).
 */
export function planDrumRackPlacement<S extends { id: string; originalMidiNote: number | null }>(
  sounds: readonly S[],
  padToVoice: Readonly<Record<string, { id?: string }>>,
  defaultBottomLeftNote: number = DRUM_RACK_BOTTOM_LEFT_NOTE,
): DrumRackPlacementPlan<S> {
  const takenPads = new Set(Object.keys(padToVoice));
  const placedIds = new Set(Object.values(padToVoice).map(v => v.id));
  const notes = sounds.map(s => s.originalMidiNote).filter((n): n is number => n != null);
  const bottomLeftNote = drumRackWindowFor(notes, defaultBottomLeftNote);
  const plan: DrumRackPlacementPlan<S> = { bottomLeftNote, placements: [], offGrid: [], padTaken: [] };

  for (const sound of sounds) {
    if (placedIds.has(sound.id)) continue;
    const pad = sound.originalMidiNote == null ? null : drumRackPadForNote(sound.originalMidiNote, bottomLeftNote);
    if (!pad) {
      plan.offGrid.push(sound);
      continue;
    }
    const key = padKey(pad.row, pad.col);
    if (takenPads.has(key)) {
      plan.padTaken.push(sound);
      continue;
    }
    takenPads.add(key);
    plan.placements.push({ padKey: key, sound });
  }
  return plan;
}

/**
 * The toast after placing: "Placed 12 Sounds on their Drum Rack pads", with the
 * window when it is not Push's default and the Sounds it had to leave.
 */
export function drumRackPlacementSummary(plan: DrumRackPlacementPlan<unknown>): string {
  const count = (n: number) => `${n} ${n === 1 ? 'Sound' : 'Sounds'}`;
  const placed = plan.placements.length;
  const first = plan.bottomLeftNote;
  const reasons: string[] = [];
  if (plan.offGrid.length > 0) {
    reasons.push(`${plan.offGrid.length} outside ${midiNoteToName(first)}–${midiNoteToName(first + 63)}`);
  }
  if (plan.padTaken.length > 0) {
    reasons.push(`${plan.padTaken.length} on a pad that is already taken`);
  }
  const left = plan.offGrid.length + plan.padTaken.length;
  const head = placed > 0
    ? `Placed ${count(placed)} on ${placed === 1 ? 'its Drum Rack pad' : 'their Drum Rack pads'}`
    : 'No Sound could go on its Drum Rack pad';
  const window = first === DRUM_RACK_BOTTOM_LEFT_NOTE ? '' : `, with the rack scrolled to ${midiNoteToName(first)} bottom-left`;
  return left > 0
    ? `${head}${window} · ${count(left)} ${left === 1 ? 'stays' : 'stay'} unplaced (${reasons.join(', ')})`
    : `${head}${window}`;
}
