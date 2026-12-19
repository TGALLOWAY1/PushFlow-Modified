/**
 * MiniGridPreview.
 *
 * Compact 8x8 grid visualization for candidate layout previews.
 * Shows voice placement with color coding.
 */

import { type Layout } from '../../../types/layout';
import { type SoundStream } from '../../state/projectState';
import { buildSoundStreamLookup } from '../../analysis/soundStreamLookup';

interface MiniGridPreviewProps {
  layout: Layout;
  soundStreams: SoundStream[];
  /** Optional size multiplier (default 1) */
  size?: number;
  /** Whether this card has a border highlight */
  highlighted?: boolean;
}

export function MiniGridPreview({ layout, soundStreams, size = 1, highlighted = false }: MiniGridPreviewProps) {
  const cellSize = Math.round(18 * size);
  const gap = Math.max(1, Math.round(cellSize * 0.09));
  const gridSize = cellSize * 8 + gap * 7;
  const soundStreamLookup = buildSoundStreamLookup(soundStreams);

  return (
    <div
      className={`rounded-lg overflow-hidden border ${
        highlighted ? 'border-accent-primary/50' : 'border-border-subtle'
      }`}
      style={{
        width: gridSize + 4,
        height: gridSize + 4,
        padding: 2,
        backgroundColor: 'var(--bg-app)',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(8, ${cellSize}px)`,
          gridTemplateRows: `repeat(8, ${cellSize}px)`,
          gap: `${gap}px`,
        }}
      >
        {/* Row 7 at top, row 0 at bottom (Push orientation) */}
        {Array.from({ length: 64 }, (_, i) => {
          const row = 7 - Math.floor(i / 8);
          const col = i % 8;
          const padKey = `${row},${col}`;
          const padToVoice = layout?.padToVoice || (layout as any)?.cells || {};
          const voice = padToVoice[padKey];
          const stream = soundStreamLookup.forVoice(voice);
          const color = stream?.color ?? voice?.color ?? 'var(--bg-pad)';

          return (
            <div
              key={padKey}
              data-occupied={voice ? 'true' : undefined}
              className="rounded-sm"
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: color,
                backgroundImage: 'var(--pad-sheen)',
                borderRadius: cellSize * 0.12,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
