/**
 * Validator Grid (center panel).
 *
 * 8x8 pad grid with voice labels, finger ownership indicators,
 * drag-to-move pads, and click-to-reassign fingers.
 * Operates on local state only — no ProjectContext dependency.
 */

import { useState, useMemo, useCallback } from 'react';
import { type Layout } from '../../types/layout';
import { type Voice } from '../../types/voice';
import { type PadFingerAssignment } from '../../types/executionPlan';
import { type PerformanceMoment } from '../../types/performanceEvent';
import { FINGER_NUMBER, fingerLabel } from '../../utils/fingerNotation';
import { type FingerType } from '../../types/fingerModel';
import { padKey, parsePadKey } from '../../types/padGrid';

const ROWS = 8;
const COLS = 8;

const ALL_FINGERS: FingerType[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

interface Props {
  layout: Layout;
  padFingerAssignment: PadFingerAssignment;
  moment: PerformanceMoment;
  violatedPads: Set<string>;
  onMovePad: (fromPadKey: string, toRow: number, toCol: number) => void;
  onReassignFinger: (padKey: string, hand: 'left' | 'right', finger: FingerType) => void;
}

export function ValidatorGrid({
  layout,
  padFingerAssignment,
  moment,
  violatedPads,
  onMovePad,
  onReassignFinger,
}: Props) {
  const [dragSource, setDragSource] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [editingPad, setEditingPad] = useState<string | null>(null);

  // Build set of active pads from moment
  const activePads = useMemo(() => {
    const set = new Set<string>();
    for (const note of moment.notes) {
      if (note.padId) set.add(note.padId);
    }
    return set;
  }, [moment]);

  const handleDragStart = useCallback((pk: string) => {
    setDragSource(pk);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, pk: string) => {
    e.preventDefault();
    setDragOver(pk);
  }, []);

  const handleDrop = useCallback(
    (targetRow: number, targetCol: number) => {
      if (dragSource) {
        const targetKey = padKey(targetRow, targetCol);
        if (targetKey !== dragSource && !layout.padToVoice[targetKey]) {
          onMovePad(dragSource, targetRow, targetCol);
        }
      }
      setDragSource(null);
      setDragOver(null);
    },
    [dragSource, layout.padToVoice, onMovePad],
  );

  const handleDragEnd = useCallback(() => {
    setDragSource(null);
    setDragOver(null);
  }, []);

  const handlePadClick = useCallback((pk: string) => {
    setEditingPad(prev => (prev === pk ? null : pk));
  }, []);

  // Render grid rows top-to-bottom (row 7 at top, row 0 at bottom)
  const rows = [];
  for (let row = ROWS - 1; row >= 0; row--) {
    const cells = [];
    for (let col = 0; col < COLS; col++) {
      const pk = padKey(row, col);
      const voice = layout.padToVoice[pk] as Voice | undefined;
      const owner = padFingerAssignment[pk];
      const isActive = activePads.has(pk);
      const isViolated = violatedPads.has(pk);
      const isDragSource = dragSource === pk;
      const isDragTarget = dragOver === pk;

      cells.push(
        <div
          key={pk}
          className={`
            tool-pad relative rounded-md border text-center flex flex-col items-center justify-center
            transition-all duration-100 select-none
            ${voice
              ? owner
                ? owner.hand === 'left' ? 'bg-hand-left text-bg-app border-hand-left' : 'bg-hand-right text-bg-app border-hand-right'
                : 'bg-bg-hover/50 border-border-strong/40'
              : 'bg-[var(--bg-pad)] border-transparent'}
            ${isActive ? 'ring-1 ring-yellow-400/50' : ''}
            ${isViolated ? 'ring-2 ring-red-500/80' : ''}
            ${isDragSource ? 'opacity-30' : ''}
            ${isDragTarget ? 'ring-2 ring-blue-400' : ''}
            ${voice ? 'cursor-pointer' : ''}
          `}
          draggable={!!voice}
          onDragStart={() => voice && handleDragStart(pk)}
          onDragOver={e => handleDragOver(e, pk)}
          onDrop={() => handleDrop(row, col)}
          onDragEnd={handleDragEnd}
          onClick={() => voice && handlePadClick(pk)}
        >
          {/* Voice label */}
          {voice && (
            <span className="text-pf-micro font-bold truncate w-full px-0.5 leading-tight">
              {voice.name.length > 8 ? voice.name.slice(0, 7) + '…' : voice.name}
            </span>
          )}

          {/* Finger label */}
          {owner && (
            <span className="text-pf-micro font-semibold">
              {fingerLabel(owner.hand, owner.finger)}
            </span>
          )}

          {/* Active indicator */}
          {isActive && !voice && (
            <span className="text-[8px] text-yellow-500">?</span>
          )}

          {/* Pad coordinate (bottom) */}
          <span className="absolute bottom-0 right-1 text-[9px] opacity-75">
            {row},{col}
          </span>
        </div>,
      );
    }
    rows.push(
      <div key={row} className="flex gap-1">
        {cells}
      </div>,
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {/* Grid */}
      <div className="tool-grid">{rows}</div>

      {/* Finger reassignment popover */}
      {editingPad && padFingerAssignment[editingPad] && (
        <FingerPicker
          padKey={editingPad}
          currentHand={padFingerAssignment[editingPad].hand}
          currentFinger={padFingerAssignment[editingPad].finger}
          onSelect={(hand, finger) => {
            onReassignFinger(editingPad, hand, finger);
            setEditingPad(null);
          }}
          onClose={() => setEditingPad(null)}
        />
      )}

      {/* Assign finger to unassigned pad */}
      {editingPad && !padFingerAssignment[editingPad] && layout.padToVoice[editingPad] && (
        <FingerPicker
          padKey={editingPad}
          currentHand="right"
          currentFinger="index"
          onSelect={(hand, finger) => {
            onReassignFinger(editingPad, hand, finger);
            setEditingPad(null);
          }}
          onClose={() => setEditingPad(null)}
        />
      )}
    </div>
  );
}

// ============================================================================
// Finger Picker Sub-component
// ============================================================================

function FingerPicker({
  padKey: pk,
  currentHand,
  currentFinger,
  onSelect,
  onClose,
}: {
  padKey: string;
  currentHand: 'left' | 'right';
  currentFinger: FingerType;
  onSelect: (hand: 'left' | 'right', finger: FingerType) => void;
  onClose: () => void;
}) {
  const [hand, setHand] = useState(currentHand);
  const coord = parsePadKey(pk);

  return (
    <div className="mt-2 p-3 bg-bg-card border border-border-strong rounded-lg">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-text-secondary">
          Reassign finger for pad {coord ? `(${coord.row},${coord.col})` : pk}
        </span>
        <button onClick={onClose} className="text-text-tertiary hover:text-text-secondary text-xs">
          ✕
        </button>
      </div>

      {/* Hand toggle */}
      <div className="flex gap-1 mb-2">
        {(['left', 'right'] as const).map(h => (
          <button
            key={h}
            onClick={() => setHand(h)}
            className={`flex-1 text-xs px-2 py-1 rounded transition-colors ${
              hand === h
                ? h === 'left'
                  ? 'bg-blue-500/30 text-blue-300 border border-blue-500/50'
                  : 'bg-purple-500/30 text-purple-300 border border-purple-500/50'
                : 'bg-bg-hover text-text-secondary border border-border-strong'
            }`}
          >
            {h}
          </button>
        ))}
      </div>

      {/* Finger buttons */}
      <div className="flex gap-1">
        {ALL_FINGERS.map(f => (
          <button
            key={f}
            onClick={() => onSelect(hand, f)}
            className={`flex-1 text-pf-micro px-1 py-1.5 rounded transition-colors ${
              hand === currentHand && f === currentFinger
                ? 'bg-yellow-500/30 text-yellow-300 border border-yellow-500/50'
                : 'bg-bg-hover text-text-secondary border border-border-strong hover:bg-bg-active'
            }`}
          >
            {FINGER_NUMBER[f]}
          </button>
        ))}
      </div>
    </div>
  );
}
