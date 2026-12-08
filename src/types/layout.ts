/**
 * Layout types for the Push 3 pad assignment artifact.
 *
 * A Layout is a static assignment from musical identities (voices)
 * to pad positions on the 8x8 Push 3 surface.
 *
 * Canonical terminology:
 * - Layout: the full pad-assignment artifact
 * - padToVoice: the mapping data structure (was "cells" in Version1)
 * - padKey(): coordinate string (was "cellKey()" in Version1)
 *
 * V3 workflow roles:
 * - Active Layout: the committed baseline (read-mostly, changed only by Promote)
 * - Working/Test Layout: the exploratory draft (created on first edit; saved with the project, decision Q1)
 * - Saved Layout Variant: a durable named alternative (kept for comparison)
 */

import { type Voice } from './voice';

/** Layout origin mode - tracks how the layout was created. */
export type LayoutMode = 'manual' | 'optimized' | 'random' | 'auto' | 'none';

/**
 * LayoutRole: the workflow role of a layout in the project.
 *
 * - 'active': the committed baseline
 * - 'working': the exploratory draft (saved with the project, decision Q1)
 * - 'variant': a durable named alternative
 */
export type LayoutRole = 'active' | 'working' | 'variant';

/**
 * Where a layout came from (T32). A layout's name is only its base name
 * ("Default"); its role and origin are never written into it, and the UI builds
 * labels from role and base name ("Draft of Default", layoutLabels.ts).
 *
 * - 'manual': a Working/Test Layout started by a manual edit of the Active Layout;
 * - 'suggested': "Suggest a starting layout";
 * - 'drum-rack': "Place as in Drum Rack" (each Sound on the pad its MIDI note plays);
 * - `candidate:<strategy>`: a Candidate Solution applied, promoted or kept
 *   (the strategy is its metadata.strategy);
 * - `variant:<id>`: loaded or promoted from that Saved Layout Variant;
 * - 'recovered': a Working/Test Layout kept automatically when an explicit
 *   action replaced it (ProjectDocument.recoveredDrafts);
 * - 'replaced-active': an Active Layout that a Promote replaced, auto-saved as
 *   a variant.
 * A variant saved from the draft keeps the draft's provenance. Absent means
 * unknown: layouts from before schema 5 whose names didn't say.
 */
export type LayoutProvenance =
  | 'manual'
  | 'suggested'
  | 'drum-rack'
  | `candidate:${string}`
  | `variant:${string}`
  | 'recovered'
  | 'replaced-active';

/**
 * Layout: A complete pad assignment configuration.
 *
 * Maps pad positions ("row,col" keys) to Voice objects.
 * This is the first core output artifact of the system.
 */
export interface Layout {
  /** Unique identifier. */
  id: string;
  /** Its base name ("Default"), with no role words; see LayoutProvenance. */
  name: string;
  /**
   * Assignment: pad key ("row,col") -> Voice.
   * This is the core mapping data structure.
   */
  padToVoice: Record<string, Voice>;
  /** Per-pad soft finger constraints, e.g., { "2,3": "L1" }. Solver prefers but does not require. */
  fingerConstraints: Record<string, string>;
  /**
   * Explicit placement locks: voice ID -> pad key.
   * Hard constraints: the solver must not move these voices.
   * These survive promote/discard and are the canonical user-facing placement rule.
   */
  placementLocks: Record<string, string>;
  /** Cached score (null if invalidated). */
  scoreCache: number | null;
  /** How this layout was created. */
  layoutMode?: LayoutMode;
  /** The workflow role of this layout. */
  role: LayoutRole;
  /**
   * If this is a working layout or variant, which layout it was branched from.
   * For active layouts, this is undefined.
   */
  baselineId?: string;
  /** Version number (incremented on save). */
  version?: number;
  /** ISO timestamp when saved. */
  savedAt?: string;
  /** Where it came from (T32); absent when unknown. */
  provenance?: LayoutProvenance;
}

/**
 * Create an empty layout with the given id, name, and role.
 */
export function createEmptyLayout(id: string, name: string, role: LayoutRole = 'active'): Layout {
  return {
    id,
    name,
    padToVoice: {},
    fingerConstraints: {},
    placementLocks: {},
    scoreCache: null,
    layoutMode: 'none',
    role,
  };
}

// ============================================================================
// Role Validation
// ============================================================================

/**
 * LayoutRoleViolation: describes a layout role invariant violation.
 */
export interface LayoutRoleViolation {
  field: string;
  expected: string;
  actual: string;
}

/**
 * Validates that a layout's fields are consistent with its declared role.
 *
 * Returns an array of violations (empty = valid). This is a defensive
 * check for data quality — the UI layer should maintain these invariants,
 * but this function can catch drift or corruption.
 *
 * Rules:
 * - 'working' layouts must have a baselineId
 * - 'variant' layouts must have a baselineId and savedAt
 * - 'active' layouts should not have a baselineId
 */
export function validateLayoutRole(layout: Layout): LayoutRoleViolation[] {
  const violations: LayoutRoleViolation[] = [];

  if (layout.role === 'working' && !layout.baselineId) {
    violations.push({
      field: 'baselineId',
      expected: 'non-empty (branched from active)',
      actual: 'undefined',
    });
  }

  if (layout.role === 'variant') {
    if (!layout.baselineId) {
      violations.push({
        field: 'baselineId',
        expected: 'non-empty (branched from active)',
        actual: 'undefined',
      });
    }
    if (!layout.savedAt) {
      violations.push({
        field: 'savedAt',
        expected: 'ISO timestamp',
        actual: 'undefined',
      });
    }
  }

  if (layout.role === 'active' && layout.baselineId) {
    violations.push({
      field: 'baselineId',
      expected: 'undefined (active layouts are the baseline)',
      actual: layout.baselineId,
    });
  }

  return violations;
}

/**
 * Returns true if the layout is valid for its declared role.
 */
export function isLayoutRoleValid(layout: Layout): boolean {
  return validateLayoutRole(layout).length === 0;
}

// ============================================================================
// Clone
// ============================================================================

/**
 * Clone a layout with a new id, name, and role.
 * Used when creating a working copy or saving as a variant.
 */
export function cloneLayout(
  source: Layout,
  id: string,
  name: string,
  role: LayoutRole,
): Layout {
  return {
    ...source,
    id,
    name,
    role,
    baselineId: source.id,
    scoreCache: null,
    savedAt: role === 'variant' ? new Date().toISOString() : undefined,
    placementLocks: { ...source.placementLocks },
    padToVoice: { ...source.padToVoice },
    fingerConstraints: { ...source.fingerConstraints },
  };
}

/**
 * Reconcile a layout's padToVoice voice metadata with canonical sound streams.
 * Updates name and color from streams while preserving all other voice fields.
 * This ensures embedded Voice copies stay in sync with the authoritative soundStreams.
 */
export function reconcileLayoutVoices(
  layout: Layout,
  streams: ReadonlyArray<{ id: string; name: string; color: string }>,
): Layout {
  if (streams.length === 0) return layout;
  const entries = Object.entries(layout.padToVoice);
  if (entries.length === 0) return layout;

  const streamMap = new Map(streams.map(s => [s.id, s]));
  let changed = false;
  const reconciledPadToVoice: Record<string, Voice> = {};

  for (const [key, voice] of entries) {
    const stream = streamMap.get(voice.id);
    if (stream && (voice.name !== stream.name || voice.color !== stream.color)) {
      reconciledPadToVoice[key] = { ...voice, name: stream.name, color: stream.color };
      changed = true;
    } else {
      reconciledPadToVoice[key] = voice;
    }
  }

  return changed ? { ...layout, padToVoice: reconciledPadToVoice } : layout;
}
