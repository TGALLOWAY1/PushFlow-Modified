import { padInk } from './padInk';
/**
 * PadGrid Component.
 *
 * Visualizes the 8x8 Push 3 grid showing:
 * - Which sounds/voices are assigned to each pad: the layout's pads first,
 *   then the plan's assignments over them (S3.3, T08), so a placed Sound the
 *   plan doesn't play (excluded from analysis, or no notes) still shows on its pad
 * - Which fingers play each pad
 * - Hand zones, in the --hand-left and --hand-right colours (S4.2, T42)
 * - Hit counts and selection state
 */

import { useMemo } from 'react';
import { type Layout } from '../../types/layout';
import { type Voice } from '../../types/voice';
import { type FingerAssignment } from '../../types/executionPlan';
import { padLabel, sharedNamePrefix } from '../analysis/padLabels';
import { formatPadLocator, formatPadPosition } from '../../utils/padPosition';
import { fingerLabel, handColor } from '../../utils/fingerNotation';

interface PadGridProps {
  layout: Layout;
  voices: Voice[];
  assignments?: FingerAssignment[];
  onPadClick?: (row: number, col: number) => void;
  /** Render smaller pads for side-by-side comparison. */
  compact?: boolean;
  /** Pad keys to highlight as "different" (for compare mode). */
  diffPads?: Set<string>;
  /** Label shown above the grid (e.g., "Candidate #1"). */
  label?: string;
  /** Tailwind color class for the label (e.g., "text-blue-400"). */
  labelColor?: string;
  /** Sounds' short labels by Sound id (S5.1): shown instead of their names. */
  shortLabels?: ReadonlyMap<string, string>;
}

/** Hands in their tokens (the same on every surface, T42); the L or R letter is the second cue. */
const HAND_COLORS = {
  left: { bg: 'color-mix(in srgb, var(--hand-left) 25%, transparent)', border: 'var(--hand-left)', text: 'var(--text-primary)' },
  right: { bg: 'color-mix(in srgb, var(--hand-right) 25%, transparent)', border: 'var(--hand-right)', text: 'var(--text-primary)' },
  Unplayable: { bg: 'rgba(239,68,68,0.2)', border: '#ef4444', text: '#fca5a5' },
  mixed: { bg: 'rgba(234,179,8,0.2)', border: '#eab308', text: '#fde68a' },
};

interface PadSummary {
  voiceId: string | null;
  voiceName: string | null;
  voiceColor: string | null;
  noteNumber: number | null;
  hands: Set<string>;
  fingers: Set<string>;
  hitCount: number;
  assignments: FingerAssignment[];
}

export function PadGrid({ layout, voices, assignments, onPadClick, compact, diffPads, label, labelColor, shortLabels }: PadGridProps) {
  const padSize = compact ? 'w-10 h-10' : 'w-14 h-14';
  const padSizeClass = compact ? 'w-10' : 'w-14';
  // Text never goes below 11 px (T64): compact pads show one line of name
  // (without the words every Sound shares) above the fingers.
  const padPx = compact ? 40 : 56;
  const nameLines = compact ? 1 : 2;
  const textSize = compact ? 'text-pf-micro' : 'text-pf-xs';
  const zoneWidth = compact ? 'w-[calc(4*2.5rem+3*0.25rem)]' : 'w-[calc(4*3.5rem+3*0.25rem)]';
  const rowLabelWidth = compact ? 'w-3 text-pf-micro' : 'w-4 text-pf-xs';
  // Voices by Sound identity, never by pitch (invariant 5)
  const voiceById = useMemo(() => {
    const map = new Map<string, Voice>();
    for (const v of voices) map.set(v.id, v);
    return map;
  }, [voices]);
  const namePrefix = useMemo(() => sharedNamePrefix(voices.map(v => v.name)), [voices]);

  // Per-pad summary: the layout's pads, then the plan's assignments over them.
  const padSummaries = useMemo(() => {
    const map = new Map<string, PadSummary>();

    for (const [key, placed] of Object.entries(layout.padToVoice)) {
      const voice = voiceById.get(placed.id);
      map.set(key, {
        voiceId: placed.id,
        voiceName: voice?.name ?? placed.name ?? 'Unknown Sound',
        voiceColor: voice?.color ?? placed.color ?? null,
        noteNumber: placed.originalMidiNote ?? null,
        hands: new Set(),
        fingers: new Set(),
        hitCount: 0,
        assignments: [],
      });
    }

    if (assignments) {
      for (const a of assignments) {
        if (a.row === undefined || a.col === undefined) continue;
        const key = `${a.row},${a.col}`;
        let summary = map.get(key);
        if (!summary) {
          const voice = a.voiceId ? voiceById.get(a.voiceId) : undefined;
          summary = {
            voiceId: a.voiceId ?? null,
            voiceName: voice?.name ?? 'Unknown Sound',
            voiceColor: voice?.color ?? null,
            noteNumber: a.noteNumber,
            hands: new Set(),
            fingers: new Set(),
            hitCount: 0,
            assignments: [],
          };
          map.set(key, summary);
        }
        summary.hands.add(a.assignedHand);
        const label = fingerLabel(a.assignedHand, a.finger);
        if (label) summary.fingers.add(label);
        summary.hitCount++;
        summary.assignments.push(a);
      }
    }

    return map;
  }, [layout, assignments, voiceById]);

  // Render rows top-to-bottom (row 7 at top, row 0 at bottom)
  const rows = [];
  for (let row = 7; row >= 0; row--) {
    const cells = [];
    for (let col = 0; col < 8; col++) {
      const padKey = `${row},${col}`;
      const summary = padSummaries.get(padKey);
      const isDiff = diffPads?.has(padKey) ?? false;

      // Determine pad colors
      let bgColor: string;
      let borderColor: string;
      let textColor: string;

      if (summary && summary.hitCount > 0) {
        const hands = [...summary.hands];
        if (hands.length === 1 && hands[0] !== 'Unplayable') {
          const scheme = HAND_COLORS[hands[0] as 'left' | 'right'] ?? HAND_COLORS.mixed;
          bgColor = scheme.bg;
          borderColor = scheme.border;
          textColor = scheme.text;
        } else if (hands.includes('Unplayable') && hands.length === 1) {
          bgColor = HAND_COLORS.Unplayable.bg;
          borderColor = HAND_COLORS.Unplayable.border;
          textColor = HAND_COLORS.Unplayable.text;
        } else {
          bgColor = HAND_COLORS.mixed.bg;
          borderColor = HAND_COLORS.mixed.border;
          textColor = HAND_COLORS.mixed.text;
        }
      } else if (summary) {
        // Placed, but the plan plays no note on it (a Sound excluded from analysis, say).
        bgColor = 'var(--bg-hover)';
        borderColor = '#334155';
        textColor = '#94a3b8';
      } else {
        bgColor = 'var(--bg-pad)';
        borderColor = 'var(--border-subtle)';
        textColor = '#475569';
      }

      if (summary?.voiceColor && !summary.hands.has('Unplayable')) {
        bgColor = summary.voiceColor;
        textColor = padInk(bgColor);
      }

      // Finger display: show most common fingers
      const fingerList = summary ? [...summary.fingers].slice(0, 2) : [];

      cells.push(
        <button
          key={padKey}
          className={`
            relative flex flex-col items-center justify-center
            ${padSize} rounded-pf-sm ${textSize} font-semibold leading-tight
            border-2 transition-all duration-100
            ${isDiff ? 'ring-2 ring-amber-400/70 z-10' : ''}
            ${summary ? (summary.hitCount > 0 ? '' : 'opacity-70') : ''}
            hover:opacity-100 hover:scale-[1.02]
          `}
          style={{ backgroundColor: bgColor, backgroundImage: 'var(--pad-sheen)', borderColor, color: textColor }}
          onClick={() => onPadClick?.(row, col)}
          title={summary
            ? `${formatPadPosition(padKey)} · ${summary.voiceName} · ${summary.hitCount > 0 ? `Fingers ${[...summary.fingers].join(', ')} · ${summary.hitCount} hits` : 'no notes in this plan'}`
            : `${formatPadPosition(padKey)} · empty`}
        >
          {summary ? (
            <>
              {/* Voice name */}
              <span
                className="block w-full px-0.5 text-center text-pf-micro font-semibold leading-[13px] overflow-hidden [overflow-wrap:anywhere]"
                style={{ display: '-webkit-box', WebkitLineClamp: nameLines, WebkitBoxOrient: 'vertical' }}
              >
                {(summary.voiceId && shortLabels?.get(summary.voiceId)) || padLabel(summary.voiceName ?? '', namePrefix, padPx, nameLines)}
              </span>
              {/* Fingers */}
              <span className="block text-pf-micro leading-none mt-0.5" style={{ color: textColor }}>
                {fingerList.join(' ')}
              </span>
              {/* Hit count badge */}
              {!compact && summary.hitCount > 0 && (
                <span className="absolute top-0.5 right-0.5 text-pf-micro font-bold rounded px-0.5" style={{ color: textColor }}>
                  {summary.hitCount}
                </span>
              )}
            </>
          ) : null}
        </button>
      );
    }
    rows.push(
      <div key={row} className="flex gap-1 items-center">
        <span className={`${rowLabelWidth} text-[var(--text-secondary)] text-right mr-1 font-mono`} aria-hidden="true">{row + 1}</span>
        {cells}
      </div>
    );
  }

  // Collect used pads for the detail table
  const usedPads = [...padSummaries.entries()]
    .filter(([, s]) => s.hitCount > 0)
    .sort((a, b) => b[1].hitCount - a[1].hitCount);

  const colLabelMl = compact ? 'ml-4' : 'ml-5';

  return (
    <div className="space-y-3">
      {/* Label above grid */}
      {label && (
        <div className={`text-pf-sm font-medium ${labelColor ?? 'text-[var(--text-secondary)]'}`}>{label}</div>
      )}
      <div className="inline-block">
        <div className="flex flex-col gap-1">
          {rows}
          {/* Column labels */}
          {!compact && (
            <div className={`flex gap-1 ${colLabelMl}`}>
              {Array.from({ length: 8 }, (_, col) => (
                <div key={col} className={`${padSizeClass} text-center ${textSize} text-[var(--text-secondary)] font-mono`} aria-hidden="true">{col + 1}</div>
              ))}
            </div>
          )}
        </div>
        {/* Zone labels */}
        {!compact && (
          <div className={`flex ${colLabelMl} mt-1 gap-1`}>
            <div className={`${zoneWidth} text-center ${textSize} text-[var(--text-secondary)] border-t-2 border-hand-left/60 pt-0.5`}>
              Left Hand
            </div>
            <div className={`${zoneWidth} text-center ${textSize} text-[var(--text-secondary)] border-t-2 border-hand-right/60 pt-0.5`}>
              Right Hand
            </div>
          </div>
        )}
      </div>

      {/* Pad assignments table (hidden in compact mode) */}
      {!compact && usedPads.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-pf-sm text-[var(--text-secondary)] font-medium">Pad Assignments ({usedPads.length} pads used)</h4>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-pf-sm">
            {usedPads.map(([padKey, summary]) => {
              const hands = [...summary.hands];
              const fingersColor = (hands.length === 1 ? handColor(hands[0]) : null) ?? 'var(--status-warn)';
              return (
                <div key={padKey} className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <span className="font-mono text-[var(--text-secondary)] w-14 tabular-nums" title={formatPadPosition(padKey)}>{formatPadLocator(padKey)}</span>
                  <span className="text-[var(--text-primary)] font-medium truncate w-16">{summary.voiceName}</span>
                  <span className="w-16" style={{ color: fingersColor }}>{[...summary.fingers].join(', ')}</span>
                  <span className="text-[var(--text-secondary)]">{summary.hitCount}x</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
