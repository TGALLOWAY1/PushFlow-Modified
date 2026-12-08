/**
 * Which Drum Rack note each pad plays in Push's 64-pad layout, and back.
 *
 * Push does not run the notes in rows of eight. The 64 pads are four 4×4
 * blocks, each the same 16-pad block the default Drum Rack view shows, so
 * the bottom-left 16 pads play the same notes in either view:
 *
 *   top-left     52–67 │ top-right     84–99
 *   bottom-left  36–51 │ bottom-right  68–83
 *
 * Inside a block the notes rise left to right, then bottom to top, four to a
 * row. (Live's Push script: DrumGroupComponent._button_coordinates_to_pad_index.)
 *
 * A pad's note is a function of its Grid Position only. Nothing here reads
 * the Sound on a pad, and a Sound's own pitch places it only when the user
 * asks ("Place as in Drum Rack"; invariant 5).
 */

import { GRID_COLS, GRID_ROWS, type PadCoord } from '../../types/padGrid';

/** C1, the bottom-left pad of an untransposed Drum Rack. */
export const DRUM_RACK_BOTTOM_LEFT_NOTE = 36;

const BLOCK = 4;
const BLOCK_NOTES = BLOCK * BLOCK;

/** The Drum Rack note the pad at (row, col) plays; row 0 is the bottom row. */
export function drumRackNoteAt(row: number, col: number, bottomLeftNote: number = DRUM_RACK_BOTTOM_LEFT_NOTE): number {
  const block = (col >= BLOCK ? 2 : 0) + (row >= BLOCK ? 1 : 0);
  return bottomLeftNote + block * BLOCK_NOTES + (row % BLOCK) * BLOCK + (col % BLOCK);
}

/** The pad that plays a Drum Rack note, or null when the note is off the 64 pads. */
export function drumRackPadForNote(note: number, bottomLeftNote: number = DRUM_RACK_BOTTOM_LEFT_NOTE): PadCoord | null {
  const index = note - bottomLeftNote;
  if (!Number.isInteger(index) || index < 0 || index >= GRID_ROWS * GRID_COLS) return null;
  const block = Math.floor(index / BLOCK_NOTES);
  const within = index % BLOCK_NOTES;
  return {
    row: Math.floor(within / BLOCK) + (block % 2 === 1 ? BLOCK : 0),
    col: (within % BLOCK) + (block >= 2 ? BLOCK : 0),
  };
}

/**
 * The bottom-left note of the 64-pad window that shows a clip's notes.
 *
 * Push opens a Drum Rack on C1, and that window stands whenever every note is
 * on it. A clip written lower or higher (a rack scrolled down to C-2, say) is
 * shown the way Push would after scrolling: the window starts on the row that
 * holds the lowest note. The rack scrolls a row of four at a time and stops
 * at note 127, so the result is a multiple of 4, at most 64.
 */
export function drumRackWindowFor(notes: readonly number[], defaultBottomLeftNote: number = DRUM_RACK_BOTTOM_LEFT_NOTE): number {
  const padCount = GRID_ROWS * GRID_COLS;
  const fits = (base: number) => notes.every(n => n >= base && n < base + padCount);
  if (notes.length === 0 || fits(defaultBottomLeftNote)) return defaultBottomLeftNote;
  const lowest = Math.max(0, Math.min(...notes));
  return Math.min(Math.floor(lowest / BLOCK) * BLOCK, 128 - padCount);
}
