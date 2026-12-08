/**
 * One staged empty state, at the grid (S2.3, T44), and the placing hint (S2.4).
 *
 * With no Sounds, a card in the grid's centre offers the two ways in, Import
 * MIDI or build a pattern in the Composer, and takes .mid files dropped on
 * it. With Sounds but nothing placed, a line in the state bar above the grid
 * says how to place them and offers the two one-click starting points, "Place
 * as in Drum Rack" (each Sound on the pad its MIDI note plays on Push) and
 * "Suggest a starting layout"; it stays off the pads, so Sounds and presets can be dropped anywhere. While a Sound is
 * armed (click-to-place, T62) the state bar names it instead. Nothing is placed
 * without a click (invariant 7).
 */

import { useRef, useState } from 'react';
import { Grid2x2, Music, Upload, Wand2, X } from 'lucide-react';

const isMidiFile = (file: File) => /\.(mid|midi)$/i.test(file.name);
const carriesFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

export function GridStartCard({ onImportFiles, onBuildPattern, onRejectedFiles }: {
  onImportFiles: (files: File[]) => void;
  onBuildPattern: () => void;
  /** Files dropped that aren't MIDI. */
  onRejectedFiles: (names: string[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const take = (files: File[]) => {
    const midi = files.filter(isMidiFile);
    const others = files.filter(f => !isMidiFile(f));
    if (midi.length > 0) onImportFiles(midi);
    if (others.length > 0) onRejectedFiles(others.map(f => f.name));
  };

  return (
    <div
      data-testid="grid-start"
      className={`absolute inset-0 z-20 flex items-center justify-center p-6 transition-colors ${dropping ? 'bg-accent-primary/10' : 'bg-bg-app/60'}`}
      onDragOver={e => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={e => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={e => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setDropping(false);
        take(Array.from(e.dataTransfer.files));
      }}
    >
      <div className={`max-w-md w-full rounded-pf-lg border bg-[var(--bg-panel)] shadow-pf-xl p-6 text-center space-y-4 ${dropping ? 'border-accent-primary' : 'border-[var(--border-default)]'}`}>
        <div className="space-y-1">
          <h2 className="text-pf-lg font-semibold text-[var(--text-primary)]">Start with some Sounds</h2>
          <p className="text-pf-sm text-[var(--text-secondary)]">
            Import a MIDI file, or drop one here: each pitch becomes a Sound you place on the grid.
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <button
            type="button"
            data-testid="grid-start-import"
            className="pf-btn pf-btn-primary text-pf-sm"
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            Import MIDI
          </button>
          <button
            type="button"
            data-testid="grid-start-composer"
            className="pf-btn pf-btn-subtle text-pf-sm"
            onClick={onBuildPattern}
          >
            <Music size={14} aria-hidden="true" />
            Build a pattern in Composer
          </button>
        </div>
        <p className="text-pf-xs text-[var(--text-tertiary)]">
          Then place them as they sit in your Drum Rack, click a Sound and a pad (or drag it there), or let PushFlow suggest a starting layout. Analysis updates as you place them.
        </p>
        <input
          ref={inputRef}
          type="file"
          accept=".mid,.midi"
          multiple
          className="hidden"
          onChange={e => {
            take(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

/**
 * For the state bar while Sounds exist but none is on the grid: the two
 * one-click starting points. "Place as in Drum Rack" is offered while at
 * least one Sound's imported note is on Push's 64 pads.
 */
export function NothingPlacedHint({ soundCount, drumRackCount, onPlaceAsInDrumRack, onSuggest }: {
  soundCount: number;
  /** Sounds "Place as in Drum Rack" would place. */
  drumRackCount: number;
  onPlaceAsInDrumRack: () => void;
  onSuggest: () => void;
}) {
  return (
    <span data-testid="grid-place-hint" className="flex items-center gap-2 min-w-0">
      <span className="text-pf-xs text-[var(--text-secondary)] truncate">
        Place your {soundCount === 1 ? 'Sound' : `${soundCount} Sounds`}: click one, then a pad (or drag it), or
      </span>
      {drumRackCount > 0 && (
        <button
          type="button"
          data-testid="place-as-in-drum-rack"
          className="pf-btn pf-btn-subtle text-pf-xs px-2 py-0.5 flex-shrink-0"
          onClick={onPlaceAsInDrumRack}
          title={`Puts ${drumRackCount === soundCount ? 'each Sound' : `${drumRackCount} of your ${soundCount} Sounds`} on the pad that plays its MIDI note in Push's 64-pad Drum Rack layout, as a Working/Test Layout you can edit, discard, or promote`}
        >
          <Grid2x2 size={12} aria-hidden="true" />
          Place as in Drum Rack
        </button>
      )}
      <button
        type="button"
        className="pf-btn pf-btn-subtle text-pf-xs px-2 py-0.5 flex-shrink-0"
        onClick={onSuggest}
        title="Places your Sounds in a natural hand position as a Working/Test Layout you can edit, discard, or promote"
      >
        <Wand2 size={12} aria-hidden="true" />
        Suggest a starting layout
      </button>
    </span>
  );
}

/** For the state bar while a Sound is armed: which one, what a click does, and how to stop. */
export function ArmedSoundHint({ name, color, placed, onStop }: {
  name: string;
  color: string;
  /** Already on the grid, so a click moves it. */
  placed: boolean;
  onStop: () => void;
}) {
  return (
    <span data-testid="grid-armed-hint" className="flex items-center gap-2 min-w-0">
      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
      <span className="text-pf-xs text-[var(--text-secondary)] truncate">
        <span className="font-semibold text-[var(--text-primary)]">{name}</span>
        {placed ? ' · click an empty pad to move it there' : ' · click an empty pad to place it'}
      </span>
      <button
        type="button"
        data-testid="grid-armed-stop"
        className="pf-btn pf-btn-subtle text-pf-xs px-2 py-0.5 flex-shrink-0"
        onClick={onStop}
        title="Stop placing (Esc)"
      >
        <X size={12} aria-hidden="true" />
        Stop placing
      </button>
    </span>
  );
}
