/**
 * WorkspaceToolbar.
 *
 * Unified top toolbar merging the old header + EditorToolbar into one
 * concise, professional bar. Contains project identity, editing controls,
 * generation, compare trigger, and settings. The layout's own actions
 * (Promote, Save variant, Discard) and its freshness live in the
 * layout-state bar above the grid (S3.2).
 */

import { useState, useRef, useEffect } from 'react';
import { useProject } from '../../state/ProjectContext';
import { type GenerationMode } from '../../hooks/useAutoAnalysis';
import { type SaveStatus } from '../../hooks/useAutoSave';
import { type OptimizerMethodKey } from '../../../engine/optimization/optimizerInterface';
import { type GreedyLayoutStrategy, GREEDY_STRATEGY_LABELS } from '../../../engine/optimization/greedyCandidatePipeline';
import { SettingsGear } from '../panels/SettingsGear';
import { SaveStatusControl } from './SaveStatusControl';
import { useViewSettings } from '../../state/viewSettings';
import { DisabledReason, useDisabledReason } from '../shared/DisabledReason';
import { Popover } from '../shared/Overlay';
import { useToast } from '../shared/Toast';
import { Brand } from '../shared/Brand';
import { Sparkles, Undo2, Redo2, Loader2, MoreHorizontal, Route as RouteIcon } from 'lucide-react';
import { LeaveProjectButton } from './LeaveProjectButton';
import { type GenerationRunRecord } from '../../state/projectState';
import {
  type GenerationProgressStore,
  useGenerationActivity,
  generationProgressParts,
  stoppedRunMessage,
  announceRun,
} from '../../hooks/generationProgress';

interface WorkspaceToolbarProps {
  onNavigateLibrary: () => void;
  /** Opens the Performance Route for this project (S9.2). */
  onOpenRoute: () => void;
  generateFull: (mode?: GenerationMode) => Promise<unknown>;
  /** Cancels the Generate in flight (T35). */
  cancelGeneration?: () => void;
  /** The Generate in flight, for the progress pill (see generationProgress.ts). */
  generationProgress: GenerationProgressStore;
  analysisPhase: 'idle' | 'analyzing' | 'generating';
  canGenerate: boolean;
  generateDisabledReason: string | null;
  compareCount: number;
  /** Why Compare is unavailable, shown next to it; null when it can open. */
  compareDisabledReason?: string | null;
  onCompare: () => void;
  onCalculateCost?: () => void;
  /** Opens the '?' shortcut sheet. */
  onOpenShortcuts?: () => void;
  hasAssignment?: boolean;
  saveStatus?: SaveStatus;
  onSave?: () => void;
  /** Downloads a copy of the project (offered when saving fails). */
  onExport?: () => void;
}

export function WorkspaceToolbar({
  onNavigateLibrary,
  onOpenRoute,
  generateFull,
  cancelGeneration,
  generationProgress,
  analysisPhase,
  canGenerate,
  generateDisabledReason,
  compareCount,
  compareDisabledReason = null,
  onCompare,
  onCalculateCost,
  onOpenShortcuts,
  hasAssignment,
  saveStatus = 'saved',
  onSave,
  onExport,
}: WorkspaceToolbarProps) {
  const { state, dispatch, undo, redo, canUndo, canRedo, undoLabel, redoLabel } = useProject();
  const toast = useToast();
  const { settings: viewSettings, toggleGridLabel } = useViewSettings();
  const generateReason = useDisabledReason(canGenerate ? null : generateDisabledReason);
  const compareReason = useDisabledReason(compareCount >= 2 ? null : compareDisabledReason);

  // A Generate that stopped early (Cancel, or Thorough's time limit) says why
  // in a toast, which is visible and announced (T35). Each run's record is new.
  const lastRun = state.lastGenerationRun;
  const toastedRunRef = useRef<GenerationRunRecord | null>(null);
  useEffect(() => {
    if (!lastRun || lastRun === toastedRunRef.current) return;
    toastedRunRef.current = lastRun;
    const message = stoppedRunMessage(lastRun);
    if (message) toast.show({ message });
  }, [lastRun, toast]);

  // Editable project name
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const startRename = () => {
    setNameDraft(state.name || 'Untitled');
    setEditingName(true);
  };
  const titleMenuRef = useRef<HTMLButtonElement>(null);
  const [titleMenuAt, setTitleMenuAt] = useState<{ x: number; y: number } | null>(null);

  // Editable BPM
  const [editingBpm, setEditingBpm] = useState(false);
  const [bpmDraft, setBpmDraft] = useState('');

  // Generation mode
  const [generationMode, setGenerationMode] = useState<GenerationMode>('fast');
  // On an empty grid Generate proposes whole layouts; it still only proposes (T37, Q4).
  const nothingPlaced = Object.keys((state.workingLayout ?? state.activeLayout).padToVoice).length === 0;
  const generateLabel = canGenerate && nothingPlaced ? 'Generate layouts from scratch' : 'Generate';

  const commitName = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== state.name) {
      dispatch({ type: 'RENAME_PROJECT', payload: trimmed });
    }
    setEditingName(false);
  };

  const commitBpm = () => {
    const val = parseInt(bpmDraft, 10);
    if (!isNaN(val) && val !== state.tempo) {
      dispatch({ type: 'SET_TEMPO', payload: val });
    }
    setEditingBpm(false);
  };

  return (
    <div className="studio-nav editor-nav flex items-center gap-2 px-4 py-2 border-b border-[var(--border-subtle)] flex-shrink-0">
      <Brand />
      {/* Library back; asks first while unkept candidates exist (S3.3) */}
      <LeaveProjectButton onLeave={onNavigateLibrary} />

      {/* Divider */}
      <div className="pf-divider-v" />

      {/* Project name: gives way, with the run's progress detail, before the
          Compare hint when the bar is crowded (T35). */}
      <div className="min-w-0 shrink-[150000]">
        {editingName ? (
          <input
            ref={nameInputRef}
            className="pf-input text-pf-base font-semibold w-48"
            value={nameDraft}
            onChange={e => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={e => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') setEditingName(false);
            }}
            autoFocus
          />
        ) : (
          <span
            data-testid="project-title"
            className="block font-headline text-pf-lg font-bold tracking-tight text-[var(--text-primary)] truncate editable-field hover:text-white transition-colors cursor-pointer"
            onClick={startRename}
            title="Click to rename"
          >
            {state.name || 'Untitled'}

          </span>
        )}
      </div>

      {/* The title menu: Rename and Export (T53: the editor had no Export). */}
      <button
        ref={titleMenuRef}
        type="button"
        data-testid="project-title-menu"
        aria-label="Project actions"
        aria-haspopup="menu"
        aria-expanded={titleMenuAt !== null}
        className="w-7 h-7 flex-shrink-0 rounded-pf-sm flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        onClick={e => {
          const r = e.currentTarget.getBoundingClientRect();
          setTitleMenuAt(prev => (prev ? null : { x: r.left, y: r.bottom + 4 }));
        }}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      {titleMenuAt && (
        <Popover
          x={titleMenuAt.x}
          y={titleMenuAt.y}
          onClose={() => setTitleMenuAt(null)}
          role="menu"
          ariaLabel="Project actions"
          returnFocusTo={titleMenuRef.current}
          testId="project-title-menu-popover"
          className="flex flex-col min-w-[190px] py-1 bg-[var(--bg-panel)] border border-[var(--border-default)] rounded-pf-lg shadow-pf-xl"
        >
          <button
            type="button"
            role="menuitem"
            className="w-full px-3 py-2 text-left text-pf-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] outline-none focus-visible:bg-[var(--bg-hover)]"
            onClick={() => { setTitleMenuAt(null); startRename(); }}
          >
            Rename project
          </button>
          <button
            type="button"
            role="menuitem"
            className="w-full px-3 py-2 text-left text-pf-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] outline-none focus-visible:bg-[var(--bg-hover)]"
            onClick={() => { setTitleMenuAt(null); onExport?.(); }}
          >
            Export project file
          </button>
        </Popover>
      )}

      {/* BPM */}
      {editingBpm ? (
        <input
          className="pf-input w-14 text-pf-sm tabular-nums text-center"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={bpmDraft}
          onChange={e => {
            const v = e.target.value.replace(/[^0-9]/g, '');
            setBpmDraft(v);
          }}
          onBlur={commitBpm}
          onKeyDown={e => {
            if (e.key === 'Enter') commitBpm();
            if (e.key === 'Escape') setEditingBpm(false);
          }}
          autoFocus
          onFocus={e => e.target.select()}
        />
      ) : (
        <span
          className="text-pf-sm text-[var(--text-tertiary)] cursor-pointer hover:text-[var(--text-secondary)] transition-colors tabular-nums editable-field whitespace-nowrap"
          onClick={() => {
            setBpmDraft(String(state.tempo));
            setEditingBpm(true);
          }}
          title="Click to change BPM"
        >
          {state.tempo} BPM
        </span>
      )}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Undo / Redo */}
      <div className="flex gap-1">
        <button
          className="pf-btn pf-btn-subtle text-pf-sm"
          data-testid="undo-button"
          onClick={undo}
          disabled={!canUndo}
          aria-label={undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
          title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>
        <button
          className="pf-btn pf-btn-subtle text-pf-sm"
          data-testid="redo-button"
          onClick={redo}
          disabled={!canRedo}
          aria-label={redoLabel ? `Redo: ${redoLabel}` : 'Redo'}
          title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Nothing to redo'}
        >
          <Redo2 size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Save status: the truth about the stored project, never a flash on click (T57). */}
      <SaveStatusControl
        status={saveStatus}
        onSave={() => onSave?.()}
        onExport={() => onExport?.()}
      />

      <div className="pf-divider-v" />

      {/* Analyze / Generate status. While Generate runs: progress with an ETA,
          and Cancel (T35). A run that stopped early says so in a toast. */}
      {state.isProcessing && (analysisPhase === 'generating' ? (
        <GenerationProgressPill store={generationProgress} onCancel={cancelGeneration} />
      ) : (
        <span className="text-pf-sm animate-pulse px-2.5 py-1 rounded-pf-md border text-cyan-400 bg-cyan-500/8 border-cyan-500/15">
          Analyzing{'\u2026'}
        </span>
      ))}
      {/* Start and finish of a Generate, for screen readers (a run that stopped
          early is announced by its toast, which sits in a live region too). */}
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="generation-announcer">
        {state.isProcessing && analysisPhase === 'generating'
          ? 'Generating candidates'
          : state.lastGenerationRun ? announceRun(state.lastGenerationRun) : ''}
      </span>

      {/* The controls stay in place during a run, disabled (T35). */}
      <div className="flex items-center gap-1.5">
        <select
          className="pf-select"
          value={state.optimizerMethod}
          onChange={(e) => dispatch({ type: 'SET_OPTIMIZER_METHOD', payload: e.target.value as OptimizerMethodKey })}
          disabled={state.isProcessing}
          title="Optimizer method"
        >
          <option value="greedy">Greedy</option>
          <option value="beam">Beam</option>
          <option value="annealing">Annealing</option>
        </select>

        {state.optimizerMethod === 'greedy' && (
          <select
            className="pf-select"
            value={state.greedyStrategy}
            onChange={(e) => dispatch({ type: 'SET_GREEDY_STRATEGY', payload: e.target.value as GreedyLayoutStrategy })}
            disabled={state.isProcessing}
            title="Layout seeding strategy"
          >
            {Object.entries(GREEDY_STRATEGY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        )}

        {state.optimizerMethod === 'annealing' && (
          <select
            className="pf-select"
            value={generationMode}
            onChange={(e) => setGenerationMode(e.target.value as GenerationMode)}
            disabled={state.isProcessing}
            title="Intensity"
          >
            <option value="fast">Quick</option>
            <option value="deep">Thorough</option>
            <option value="auto">Auto</option>
          </select>
        )}

        <button
          className={`pf-btn text-pf-sm font-medium ${
            canGenerate && !state.isProcessing
              ? 'pf-btn-primary'
              : 'bg-[var(--bg-card)] text-[var(--text-tertiary)] border border-[var(--border-subtle)] cursor-not-allowed'
          }`}
          onClick={() => canGenerate && !state.isProcessing && generateFull(generationMode)}
          disabled={!canGenerate || state.isProcessing}
          aria-describedby={generateReason.describedBy}
          title={canGenerate
            ? nothingPlaced
              ? 'Propose whole layouts for your Sounds, shown read-only: nothing is placed until you use one'
              : 'Generate optimized layouts'
            : generateDisabledReason ?? undefined}
        >
          <Sparkles size={14} aria-hidden="true" />{generateLabel}
        </button>
        <DisabledReason id={generateReason.id} reason={canGenerate ? null : generateDisabledReason} className="whitespace-nowrap" />
      </div>

      {/* The Performance Route: the whole song, what you do on Push (S9.2) */}
      <button
        type="button"
        data-testid="toolbar-route"
        className="pf-btn pf-btn-subtle text-pf-sm flex items-center gap-1.5"
        onClick={onOpenRoute}
        title="Performance Route: what you do on Push, section by section, with the Active Layout"
      >
        <RouteIcon size={14} aria-hidden="true" />
        Route
      </button>

      {/* Compare */}
      <button
        data-testid="toolbar-compare"
        className={`pf-btn text-pf-sm ${
          compareCount >= 2
            ? 'bg-[var(--selected-fill)] hover:bg-bg-hover text-white border border-accent-primary'
            : 'pf-btn-subtle opacity-50 cursor-not-allowed'
        }`}
        onClick={onCompare}
        disabled={compareCount < 2}
        aria-describedby={compareReason.describedBy}
        title={compareCount >= 2 ? `Compare ${compareCount} selected layouts` : compareDisabledReason ?? undefined}
      >
        Compare{compareCount >= 2 ? ` (${compareCount})` : ''}
      </button>
      {/* Gives way last (after the project name and the run's progress
          detail, whose shrink factors dwarf its 1), only when a run's progress
          needs the room; the Compare button's title says it in full. */}
      <DisabledReason id={compareReason.id} reason={compareCount >= 2 ? null : compareDisabledReason} className="whitespace-nowrap min-w-0 truncate" />

      {/* Settings gear */}
      <SettingsGear
        gridLabels={viewSettings.gridLabels}
        onToggleGridLabel={toggleGridLabel}
        costToggles={state.costToggles}
        onCostToggleChange={(toggles) => dispatch({ type: 'SET_COST_TOGGLES', payload: toggles })}
        onCalculateCost={onCalculateCost}
        hasAssignment={hasAssignment}
        onOpenShortcuts={onOpenShortcuts}
      />
    </div>
  );
}

/**
 * "Candidate 2 of 3 · ~8 s left · iteration 1,200 of 3,200" and Cancel.
 * Subscribes to the progress store itself, so a progress report re-renders
 * only this pill. When the bar is crowded the iteration count truncates first,
 * then the candidate count; the time left is never cut.
 */
function GenerationProgressPill({ store, onCancel }: { store: GenerationProgressStore; onCancel?: () => void }) {
  const activity = useGenerationActivity(store);
  const { step, eta, iterations } = activity
    ? generationProgressParts(activity)
    : { step: 'Generating…', eta: null, iterations: null };
  const text = [step, eta, iterations].filter(Boolean).join(' · ');
  // Explicit minimums let the parts truncate (a flex item's automatic minimum
  // is its whole text) while keeping the spinner, the time left and Cancel.
  return (
    <div data-testid="generation-status" className="flex items-center gap-1 min-w-[14.5rem] shrink-[100000]">
      <span
        data-testid="generation-progress"
        className="flex items-center gap-1.5 min-w-[10.25rem] max-w-full overflow-hidden whitespace-nowrap text-pf-sm px-2.5 py-1 rounded-pf-md border text-accent-primary-soft bg-[var(--accent-muted)] border-accent-primary/15 tabular-nums"
        title={text}
      >
        <Loader2 size={13} className="animate-spin flex-shrink-0" aria-hidden="true" />
        {/* The leading space starts each part's line, so it isn't drawn (the
            gap spaces them), but it keeps the text readable as one sentence.
            Shrink factors: the iteration count gives way first (its huge
            factor leaves the step a sub-pixel share), then the step; factors
            stay >= 1, since flexbox hands out only part of the needed shrink
            when the remaining factors sum to less than one. */}
        <span className="min-w-0 truncate">{step}</span>
        {eta && <span className="flex-shrink-0">{' · '}{eta}</span>}
        {iterations && <span className="min-w-0 truncate shrink-[100000]">{' · '}{iterations}</span>}
      </span>
      {onCancel && (
        <button
          type="button"
          data-testid="generation-cancel"
          className="pf-btn pf-btn-subtle text-pf-sm min-h-[24px] px-2.5 flex-shrink-0"
          onClick={onCancel}
          title="Stop this run; your current candidates stay"
        >
          Cancel
        </button>
      )}
    </div>
  );
}

