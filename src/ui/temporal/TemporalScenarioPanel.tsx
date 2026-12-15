/**
 * Temporal Scenario Panel (left panel).
 *
 * Dropdown to select a temporal scenario, description text,
 * constraint tags, and a reset button.
 */

import { type TemporalScenario } from './types';

interface Props {
  scenarios: TemporalScenario[];
  selectedId: string;
  onSelect: (id: string) => void;
  onReset: () => void;
  isDirty: boolean;
}

export function TemporalScenarioPanel({
  scenarios,
  selectedId,
  onSelect,
  onReset,
  isDirty,
}: Props) {
  const selected = scenarios.find(s => s.id === selectedId);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="section-header">
        Scenario
      </h2>

      {/* Dropdown */}
      <select
        value={selectedId}
        onChange={(e: { target: { value: string } }) => onSelect(e.target.value)}
        className="w-full bg-bg-card border border-border-strong rounded px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary-soft"
      >
        {scenarios.map(s => (
          <option key={s.id} value={s.id}>
            {s.id}: {s.title}
          </option>
        ))}
      </select>

      {/* Description */}
      {selected && (
        <div className="text-xs text-text-secondary leading-relaxed">
          {selected.description}
        </div>
      )}

      {/* Constraint Tags */}
      {selected && (
        <div className="flex flex-wrap gap-1.5">
          {selected.constraintIds.map(c => (
            <span
              key={c}
              className="text-pf-micro px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30"
            >
              {c}
            </span>
          ))}
          <span
            className={`text-pf-micro px-2 py-0.5 rounded-full border ${
              selected.expectedInitialStatus === 'violation'
                ? 'bg-red-500/20 text-red-300 border-red-500/30'
                : selected.expectedInitialStatus === 'degraded'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                : 'bg-green-500/20 text-green-300 border-green-500/30'
            }`}
          >
            expects: {selected.expectedInitialStatus}
          </span>
        </div>
      )}

      {/* Moment count */}
      {selected && (
        <div className="text-pf-micro text-text-tertiary">
          {selected.moments.length} moments, {selected.moments.length - 1} transitions
        </div>
      )}

      {/* Fix hint */}
      {selected?.fixHint && (
        <div className="text-pf-micro text-amber-400/80 bg-amber-500/10 border border-amber-500/20 rounded px-2 py-1.5 leading-relaxed">
          {selected.fixHint}
        </div>
      )}

      {/* Notes */}
      {selected?.notesForWhyThisScenarioExists && (
        <div className="text-pf-micro text-text-tertiary bg-bg-card/50 border border-border-default/50 rounded px-2 py-1.5 leading-relaxed">
          {selected.notesForWhyThisScenarioExists}
        </div>
      )}

      {/* Reset button */}
      {isDirty && (
        <button
          onClick={onReset}
          className="w-full bg-bg-hover hover:bg-bg-active text-text-secondary text-xs px-3 py-2 rounded transition-colors"
        >
          Reset to Original
        </button>
      )}
    </div>
  );
}
