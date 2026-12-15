/**
 * PerformanceWorkspace.
 *
 * Redesigned workspace centered around three focal points:
 * 1. The Push grid (large, dominant, center)
 * 2. The timeline (directly below grid, tightly coupled)
 * 3. Layout options (right column with mini grid previews)
 *
 * Layout: full-viewport 3-column with unified top toolbar.
 * - Left: tabbed Sounds/Events panel
 * - Center: Grid + Timeline stacked
 * - Right: tabbed Costs/Layouts panel (mirrors left panel structure)
 * - Bottom drawer: the transport bar, then the Timeline | Composer tabs (collapsible)
 *
 * The transport is the project's (S4.3a, TransportProvider, mounted by
 * ProjectShell so the Performance Route shares it): it plays whichever drawer
 * tab is shown, and its bar stays in view with the drawer collapsed.
 */

import { useState, useCallback, useRef, useEffect, useLayoutEffect, useReducer, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Waves, ListMusic, Library, BarChart3, LayoutGrid, ChevronDown, ChevronUp, Maximize2 } from 'lucide-react';
import { useProject } from '../../state/ProjectContext';
import { useAutoAnalysis } from '../../hooks/useAutoAnalysis';
import { useIdentityMatchingNotice } from '../../hooks/useIdentityMatchingNotice';
import { useProjectNotices } from '../../hooks/useProjectNotices';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { exportProjectToFile } from '../../persistence/projectStorage';
import { useToast } from '../shared/Toast';
import { useViewSettings } from '../../state/viewSettings';
import { drumRackPlacementFor, getActiveTrace, getDisplayedCandidate, hasTraceOnScreen, isPadLocked, resolveInspectedLayout, type SoundStream } from '../../state/projectState';
import { drumRackPlacementSummary } from '../../../engine/mapping/drumRackPlacement';
import { liveCompareIds, canCompare } from '../../state/compareSet';
import { resolvePresetDrop, soundForPresetLane, FOREIGN_PRESET_MESSAGE } from '../../state/presetDrop';

import { WorkspaceToolbar } from './WorkspaceToolbar';
import { TransportBar } from './TransportBar';
import { DrawerToolbarSlot } from '../TimelineToolbar';
import { VoicePalette } from '../VoicePalette';
import { EventsPanel } from '../EventsPanel';
import { InteractiveGrid } from '../InteractiveGrid';
import { UnifiedTimeline } from '../UnifiedTimeline';
import { WorkspacePatternStudio } from './WorkspacePatternStudio';
import { ActiveLayoutSummary } from '../panels/ActiveLayoutSummary';
import { PerformanceCostsPanel } from '../panels/PerformanceCostsPanel';
import { LayoutOptionsPanel } from '../panels/LayoutOptionsPanel';
import { CompareModal } from '../panels/CompareModal';
import { MoveTracePanel } from '../panels/MoveTracePanel';
import { PresetLibraryPanel } from '../composer/PresetLibraryPanel';
import { PresetInspector } from '../composer/PresetInspector';
import { loadComposerPresets } from '../../persistence/composerPresetStorage';
import {
  type PlacedPresetInstance,
  type ComposerPreset,
  type PresetDragPreview,
  createInitialComposerWorkspaceState,
  presetPadFingerConstraint,
} from '../../../types/composerPreset';
import {
  composerWorkspaceReducer,
} from '../../state/composerWorkspaceReducer';
import {
  mirrorPreset,
  mirrorPads,
  validatePlacement,
} from '../../../engine/mapping/presetTransform';
import { generateId } from '../../../utils/idGenerator';
import { padKey } from '../../../types/padGrid';
import { gridRegionMinHeight, useMeasuredPadSize } from './gridSizing';
import { MomentDock } from './MomentDock';
import { DrawerSplitter } from './DrawerSplitter';
import { CENTER_MIN_WIDTH, fitSidePanels, maxPanelWidth } from './panelSizing';
import { ArmedSoundHint, GridStartCard, NothingPlacedHint } from './GridEmptyState';
import { LayoutStateBar } from './LayoutStateBar';
import { useInspectedAnalysis } from '../../hooks/useInspectedAnalysis';
import { useReadOnlyHint } from '../../hooks/useReadOnlyHint';
import { ShortcutSheet } from '../shared/ShortcutSheet';
import { useLaneImport } from '../../hooks/useLaneImport';
import {
  DRAWER_HEAD_HEIGHT,
  DRAWER_TAB_BAR_HEIGHT,
  drawerHeightFor,
  loadDrawerPrefs,
  maxDrawerHeight,
  minDrawerHeight,
  saveDrawerPrefs,
  type DrawerPrefs,
} from './drawerSizing';
import { timelineContentHeight } from '../timelineLayout';
import { EventsNavigationProvider, type EventsNavigation } from './eventsNavigation';
import { ToggleButton } from '../shared/ToggleButton';
import { type EventsFilter } from '../../analysis/eventDifficulty';

type LeftPanelTab = 'sounds' | 'events' | 'presets';
type RightPanelTab = 'costs' | 'layouts';
type TimelineTab = 'timeline' | 'composer';

// Panel width constraints
const LEFT_MIN = 200;
const LEFT_MAX = 500;
const LEFT_DEFAULT = 320;
const RIGHT_MIN = 280;
const RIGHT_MAX = 600;
const RIGHT_DEFAULT = 340;
/** A collapsed side panel, and the drag handle beside an open one. */
const COLLAPSED_PANEL_WIDTH = 36;
const RESIZE_HANDLE_WIDTH = 8;

/**
 * One bottom-drawer tab's content. The inactive panel stays mounted but is not
 * displayed and is inert: nothing in it can take focus, clicks or keys.
 */
function DrawerPanel({ tab, active, className = '', children }: {
  tab: TimelineTab;
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.inert = !active;
  }, [active]);
  return (
    <div
      ref={ref}
      data-testid={`drawer-panel-${tab}`}
      aria-hidden={!active}
      className={`h-full ${active ? '' : 'hidden'} ${className}`}
    >
      {children}
    </div>
  );
}

/** The editor. Its view settings and transport come from ProjectShell, shared with the Route. */
export function PerformanceWorkspace() {
  const { state, dispatch, transact } = useProject();
  const navigate = useNavigate();
  const {
    generateFull, cancelGeneration, calculateCost, generationProgress, analysisPhase, canGenerate, generateDisabledReason,
  } = useAutoAnalysis();
  useIdentityMatchingNotice(state);
  // The notices a migration left in the project, once (S4.4: mute became rehearsal-only).
  useProjectNotices();
  const { saveStatus, saveNow } = useAutoSave(state);
  // The '?' sheet, generated from the input table (T61).
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  useKeyboardShortcuts({ onSave: saveNow, onOpenShortcuts: openShortcuts });
  const toast = useToast();
  // The inspected layout's own plan, from the cache (S3.2); and the hint that
  // refuses edits while a read-only layout is on screen.
  const inspectedScoring = useInspectedAnalysis();
  const { refuse: refuseEdit } = useReadOnlyHint();
  // "Export a copy": the way out when saving keeps failing. Until P8 moves the
  // Composer's pattern into the project it lives in localStorage, and the file
  // carries it too, so the toast says so (T57).
  const handleExport = useCallback(() => {
    const { composerPatternIncluded } = exportProjectToFile(state);
    toast.show({ message: composerPatternIncluded ? 'Exported \u00b7 Composer pattern included' : 'Exported' });
  }, [state, toast]);
  const { settings: viewSettings, setRehearseView } = useViewSettings();
  // The Rehearse view (S4.4, F7-03): both side panels collapsed, as a view
  // setting remembered per viewer. It overrides each panel's own collapse, so
  // turning it off brings them back as they were.
  const rehearseView = viewSettings.rehearseView;

  // Handle ?view=presets query param
  const [searchParams] = useSearchParams();
  const initialView = searchParams.get('view');
  if (initialView === 'presets') {
    console.log('[PushFlow] View Presets mode detected in URL');
  }

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftPanelTab>(initialView === 'presets' ? 'presets' : 'sounds');
  const [rightTab, setRightTab] = useState<RightPanelTab>(initialView === 'presets' ? 'costs' : 'layouts');
  const [rightCollapsed, setRightCollapsed] = useState(initialView === 'presets');
  const [timelineTab, setTimelineTab] = useState<TimelineTab>(initialView === 'presets' ? 'composer' : 'timeline');
  // What is on screen: a panel is hidden when collapsed, or in the Rehearse view.
  const leftHidden = leftCollapsed || rehearseView;
  const rightHidden = rightCollapsed || rehearseView;
  // Anything that asks for a panel (its strip, Show events, a saved variant) leaves the Rehearse view.
  const openPanel = useCallback((side: 'left' | 'right') => {
    setRehearseView(false);
    if (side === 'left') setLeftCollapsed(false);
    else setRightCollapsed(false);
  }, [setRehearseView]);

  // The Events list's filter (T27): the Analysis panel's "N need attention"
  // applies one and brings the Events tab up.
  const [eventsFilter, setEventsFilter] = useState<EventsFilter>('all');
  const showEvents = useCallback((filter: EventsFilter) => {
    setEventsFilter(filter);
    setLeftTab('events');
    openPanel('left');
  }, [openPanel]);
  const eventsNavigation = useMemo<EventsNavigation>(
    () => ({ filter: eventsFilter, setFilter: setEventsFilter, showEvents }),
    [eventsFilter, showEvents],
  );

  // Composer preset library state
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [mirroredPresets, setMirroredPresets] = useState<Set<string>>(new Set());
  const handleToggleMirror = useCallback((presetId: string) => {
    setMirroredPresets(prev => {
      const next = new Set(prev);
      if (next.has(presetId)) next.delete(presetId);
      else next.add(presetId);
      return next;
    });
  }, []);

  // Composer workspace assembly state
  const [composerWorkspace, composerDispatch] = useReducer(
    composerWorkspaceReducer,
    undefined,
    createInitialComposerWorkspaceState,
  );

  // Get currently occupied pads (for collision detection during placement)
  const occupiedPads = useMemo(() => {
    const occupied = new Set<string>();
    const layout = state.workingLayout ?? state.activeLayout;
    if (layout) {
      for (const key of Object.keys(layout.padToVoice)) {
        occupied.add(key);
      }
    }
    return occupied;
  }, [state.workingLayout, state.activeLayout]);

  // Compute highlighted pads for selected instance
  const highlightedInstancePads = useMemo(() => {
    if (!composerWorkspace.selectedInstanceId) return undefined;
    const instance = composerWorkspace.placedInstances.find(
      i => i.id === composerWorkspace.selectedInstanceId
    );
    if (!instance) return undefined;
    const keys = new Set<string>();
    for (const pad of instance.pads) {
      keys.add(padKey(
        instance.anchorRow + pad.position.rowOffset,
        instance.anchorCol + pad.position.colOffset,
      ));
    }
    return keys;
  }, [composerWorkspace.selectedInstanceId, composerWorkspace.placedInstances]);

  // Dragging preset state (for the ghost preview; the Mirror toggle sets isMirrored)
  const [draggingPreset, setDraggingPreset] = useState<{ preset: ComposerPreset; isMirrored: boolean } | null>(null);
  const [dragPreview, setDragPreview] = useState<PresetDragPreview | null>(null);

  const handleDragStartPreset = useCallback((presetId: string, isMirrored: boolean) => {
    const presets = loadComposerPresets();
    const preset = presets.find(p => p.id === presetId);
    if (preset) {
      setDraggingPreset({ preset, isMirrored });
    }
  }, []);

  const handleDragEndPreset = useCallback(() => {
    setDraggingPreset(null);
    setDragPreview(null);
  }, []);

  // Update ghost preview when dragging preset mirror state changes
  const handleGridDragOver = useCallback((anchorRow: number, anchorCol: number) => {
    if (!draggingPreset) {
      setDragPreview(null);
      return;
    }
    const effectivePreset = draggingPreset.isMirrored
      ? mirrorPreset(draggingPreset.preset)
      : draggingPreset.preset;
    const validation = validatePlacement(effectivePreset.pads, anchorRow, anchorCol, occupiedPads);
    setDragPreview({
      presetId: draggingPreset.preset.id,
      anchorRow,
      anchorCol,
      isMirrored: draggingPreset.isMirrored,
      isValid: validation.valid,
      pads: effectivePreset.pads,
      boundingBox: effectivePreset.boundingBox,
    });
  }, [draggingPreset, occupiedPads]);

  const handleGridDragLeave = useCallback(() => {
    setDragPreview(null);
  }, []);

  // Handle preset drop on grid. Validated against the layout at drop time and
  // refused with a visible reason (T65 slice); read through a ref by the grid.
  const presetDropStateRef = useRef({ state, draggingPreset });
  presetDropStateRef.current = { state, draggingPreset };
  const handlePresetDrop = useCallback((presetId: string, anchorRow: number, anchorCol: number, isMirroredFromDrag: boolean) => {
    const { state: current, draggingPreset: dragging } = presetDropStateRef.current;
    const preset = loadComposerPresets().find(p => p.id === presetId);
    setDraggingPreset(null);
    setDragPreview(null);
    // Nothing is placed on a read-only layout (S3.2).
    if (!preset || refuseEdit()) return;

    // The workspace-level mirror state wins while a drag is active.
    const isMirrored = dragging ? dragging.isMirrored : isMirroredFromDrag;
    const result = resolvePresetDrop({
      preset,
      anchorRow,
      anchorCol,
      isMirrored,
      layout: current.workingLayout ?? current.activeLayout,
      soundStreams: current.soundStreams,
    });
    if (!result.ok) {
      toast.show({ message: result.reason, durationMs: 8000 });
      return;
    }

    // One undo step: the pads and any verified finger preferences.
    transact('Place preset', () => {
      dispatch({ type: 'MERGE_ASSIGN_PADS', payload: result.padToVoice });
      for (const [key, constraint] of Object.entries(result.fingerConstraints)) {
        dispatch({ type: 'SET_FINGER_CONSTRAINT', payload: { padKey: key, constraint } });
      }
    });

    const placed = result.preset;
    const instance: PlacedPresetInstance = {
      id: generateId('pinst'),
      presetId,
      presetName: placed.name,
      anchorRow,
      anchorCol,
      isMirrored,
      pads: placed.pads,
      config: placed.config,
      lanes: placed.lanes,
      events: placed.events,
      boundingBox: placed.boundingBox,
    };
    composerDispatch({ type: 'PLACE_PRESET', instance });
  }, [dispatch, transact, toast, refuseEdit]);

  // Resizable panel state
  const [leftWidth, setLeftWidth] = useState(LEFT_DEFAULT);
  const [rightWidth, setRightWidth] = useState(RIGHT_DEFAULT);
  const isResizing = useRef<'left' | 'right' | null>(null);
  const startX = useRef(0);
  const startWidth = useRef(0);

  // The side panels give way so the centre keeps room for the timeline's
  // transport cluster and its "⋯" button (T05): the widths the viewer dragged
  // to are kept, and shown only as wide as the measured body allows.
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  const [bodyWidth, setBodyWidth] = useState(0);
  useLayoutEffect(() => {
    if (!bodyEl) return;
    const measure = () => {
      const style = getComputedStyle(bodyEl);
      const w = bodyEl.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (w > 0) setBodyWidth(prev => (prev === w ? prev : w));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bodyEl);
    return () => observer.disconnect();
  }, [bodyEl]);
  const fixedWidth = (leftHidden ? COLLAPSED_PANEL_WIDTH : RESIZE_HANDLE_WIDTH)
    + (rightHidden ? COLLAPSED_PANEL_WIDTH : 0) + RESIZE_HANDLE_WIDTH;
  // What the open panels may take together; unknown until the body is measured.
  const panelRoom = bodyWidth > 0 ? bodyWidth - fixedWidth - CENTER_MIN_WIDTH : Infinity;
  const shownPanels = fitSidePanels(
    panelRoom,
    { left: leftHidden ? 0 : leftWidth, right: rightHidden ? 0 : rightWidth },
    { left: leftHidden ? 0 : LEFT_MIN, right: rightHidden ? 0 : RIGHT_MIN },
  );
  const shownLeftWidth = leftHidden ? COLLAPSED_PANEL_WIDTH : shownPanels.left;
  const shownRightWidth = rightHidden ? COLLAPSED_PANEL_WIDTH : shownPanels.right;
  // Read by the drag handlers, which are bound once.
  const panelLayout = useRef({ room: panelRoom, left: shownPanels.left, right: shownPanels.right });
  panelLayout.current = { room: panelRoom, left: shownPanels.left, right: shownPanels.right };

  // Measured grid (T04): the pads are sized to the grid region, never scaled;
  // the moment dock sits beside the frame, or under it in a narrow centre (S4.2).
  const [gridRegionRef, padSize, dockPlacement] = useMeasuredPadSize();
  // What the grid region needs at its smallest: the drawer never takes it.
  const gridMin = gridRegionMinHeight(dockPlacement);

  // Bottom drawer: fits the timeline's content (at most ~40% of the centre
  // column) unless the viewer dragged the splitter; remembered per viewer.
  const [centerEl, setCenterEl] = useState<HTMLDivElement | null>(null);
  const [centerHeight, setCenterHeight] = useState(0);
  useLayoutEffect(() => {
    if (!centerEl) return;
    const measure = () => {
      const h = centerEl.clientHeight;
      if (h > 0) setCenterHeight(prev => (prev === h ? prev : h));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(centerEl);
    return () => observer.disconnect();
  }, [centerEl]);
  const [drawerPrefs, setDrawerPrefs] = useState<DrawerPrefs>(loadDrawerPrefs);
  const commitDrawerPrefs = useCallback((next: DrawerPrefs) => {
    setDrawerPrefs(next);
    saveDrawerPrefs(next);
  }, []);
  // The drawer fits the timeline's content while the timeline is shown. The
  // Composer gets the full default height instead: its lanes need the room, and
  // the height must not follow the Sound count there, because a first note on
  // a new lane adds a Sound and re-fitting then moved the whole Composer up one
  // lane under the pointer (T69).
  const drawerContentHeight = timelineTab === 'composer'
    ? Number.POSITIVE_INFINITY
    : timelineContentHeight(state.soundStreams.length);
  const drawerHeight = centerHeight > 0
    ? drawerHeightFor(centerHeight, drawerContentHeight, drawerPrefs, gridMin)
    : undefined;
  const drawerCollapsed = drawerPrefs.collapsed;
  const setDrawerCollapsed = useCallback((collapsed: boolean) => {
    commitDrawerPrefs({ ...drawerPrefs, collapsed });
  }, [drawerPrefs, commitDrawerPrefs]);
  const openDrawerTab = useCallback((tab: TimelineTab) => {
    setTimelineTab(tab);
    if (drawerPrefs.collapsed) commitDrawerPrefs({ ...drawerPrefs, collapsed: false });
  }, [drawerPrefs, commitDrawerPrefs]);
  // Where the shown tab puts its own controls, in the tab row (the timeline's Zoom and + MIDI).
  const [drawerToolbarSlot, setDrawerToolbarSlot] = useState<HTMLDivElement | null>(null);

  // Compare state
  const [selectedForCompare, setSelectedForCompare] = useState<Set<string>>(new Set());
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  // Resize handlers
  const handleResizeStart = useCallback((side: 'left' | 'right', e: React.MouseEvent) => {
    isResizing.current = side;
    startX.current = e.clientX;
    // Start from the width on screen, which may be less than the one remembered.
    startWidth.current = side === 'left' ? panelLayout.current.left : panelLayout.current.right;
    e.preventDefault();
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing.current) return;
      const dx = e.clientX - startX.current;
      const { room, left, right } = panelLayout.current;
      if (isResizing.current === 'left') {
        setLeftWidth(Math.max(LEFT_MIN, Math.min(maxPanelWidth(room, right, LEFT_MIN, LEFT_MAX), startWidth.current + dx)));
      } else {
        setRightWidth(Math.max(RIGHT_MIN, Math.min(maxPanelWidth(room, left, RIGHT_MIN, RIGHT_MAX), startWidth.current - dx)));
      }
    };
    const handleMouseUp = () => { isResizing.current = null; };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Resolve selected preset for inspector
  const inspectorPreset = useMemo(() => {
    // Priority: placed instance > library selection
    const instance = composerWorkspace.placedInstances.find(
      i => i.id === composerWorkspace.selectedInstanceId
    );
    if (instance) {
      // Reconstruct a ComposerPreset-like object from the instance
      return {
        preset: {
          id: instance.presetId,
          name: instance.presetName,
          createdAt: 0,
          updatedAt: 0,
          pads: instance.pads,
          config: instance.config,
          lanes: instance.lanes,
          events: instance.events,
          handedness: 'both' as const,
          mirrorEligible: false,
          boundingBox: instance.boundingBox,
          tags: [],
        },
        instance,
      };
    }
    if (selectedPresetId) {
      const presets = loadComposerPresets();
      const preset = presets.find(p => p.id === selectedPresetId);
      if (preset) return { preset, instance: null };
    }
    return null;
  }, [selectedPresetId, composerWorkspace.selectedInstanceId, composerWorkspace.placedInstances]);

  const handleRemoveInstance = useCallback((instanceId: string) => {
    const instance = composerWorkspace.placedInstances.find(i => i.id === instanceId);
    if (!instance || refuseEdit()) return;

    // Remove pads and finger constraints from grid
    for (const pad of instance.pads) {
      const absRow = instance.anchorRow + pad.position.rowOffset;
      const absCol = instance.anchorCol + pad.position.colOffset;
      const key = padKey(absRow, absCol);
      dispatch({ type: 'REMOVE_VOICE_FROM_PAD', payload: { padKey: key } });
      dispatch({ type: 'SET_FINGER_CONSTRAINT', payload: { padKey: key, constraint: null } });
    }

    composerDispatch({ type: 'REMOVE_INSTANCE', instanceId });
  }, [composerWorkspace.placedInstances, dispatch, refuseEdit]);

  // Handle in-place mirror of a placed instance
  const handleMirrorInstance = useCallback((instanceId: string) => {
    const instance = composerWorkspace.placedInstances.find(i => i.id === instanceId);
    if (!instance || refuseEdit()) return;

    // Mirror the pads
    const mirroredPads = mirrorPads(instance.pads, instance.boundingBox);

    // Validate the new placement
    // First remove the current instance's pads from occupied set
    const currentPadKeys = new Set<string>();
    for (const pad of instance.pads) {
      currentPadKeys.add(padKey(
        instance.anchorRow + pad.position.rowOffset,
        instance.anchorCol + pad.position.colOffset,
      ));
    }
    // A locked Sound is not moved by a mirror (canon section 11).
    const shownLayout = state.workingLayout ?? state.activeLayout;
    if ([...currentPadKeys].some(k => isPadLocked(shownLayout, k))) {
      window.alert('Cannot mirror here:\nLocked \u00b7 Unlock to move');
      return;
    }
    const occupiedWithoutSelf = new Set([...occupiedPads].filter(k => !currentPadKeys.has(k)));
    const validation = validatePlacement(mirroredPads, instance.anchorRow, instance.anchorCol, occupiedWithoutSelf);

    if (!validation.valid) {
      window.alert(`Cannot mirror here:\n${validation.reasons.join('\n')}`);
      return;
    }

    // Each lane's pad is its project Sound, resolved by id as at drop time
    // (never the raw lane id, which the performance's events don't carry).
    const soundByLane = new Map<string, SoundStream>();
    for (const pad of mirroredPads) {
      const sound = soundForPresetLane(pad.laneId, state.soundStreams);
      if (!sound) {
        toast.show({ message: FOREIGN_PRESET_MESSAGE, durationMs: 8000 });
        return;
      }
      soundByLane.set(pad.laneId, sound);
    }

    // Remove old pad assignments and finger constraints
    for (const pad of instance.pads) {
      const absRow = instance.anchorRow + pad.position.rowOffset;
      const absCol = instance.anchorCol + pad.position.colOffset;
      const key = padKey(absRow, absCol);
      dispatch({ type: 'REMOVE_VOICE_FROM_PAD', payload: { padKey: key } });
      dispatch({ type: 'SET_FINGER_CONSTRAINT', payload: { padKey: key, constraint: null } });
    }

    // Apply mirrored pad assignments
    const newPadToVoice: Record<string, any> = {};
    for (const pad of mirroredPads) {
      const absRow = instance.anchorRow + pad.position.rowOffset;
      const absCol = instance.anchorCol + pad.position.colOffset;
      const key = padKey(absRow, absCol);
      const sound = soundByLane.get(pad.laneId)!;
      newPadToVoice[key] = {
        id: sound.id,
        name: sound.name,
        sourceType: 'midi_track' as const,
        sourceFile: `preset:${instance.presetName}`,
        originalMidiNote: sound.originalMidiNote,
        color: sound.color,
      };
    }
    dispatch({ type: 'MERGE_ASSIGN_PADS', payload: newPadToVoice });

    // Set finger constraints for mirrored pads; unverified fingering is not applied (F9-12)
    for (const pad of mirroredPads) {
      const constraint = presetPadFingerConstraint(pad);
      if (!constraint) continue;
      const key = padKey(instance.anchorRow + pad.position.rowOffset, instance.anchorCol + pad.position.colOffset);
      dispatch({ type: 'SET_FINGER_CONSTRAINT', payload: { padKey: key, constraint } });
    }

    // Update workspace state
    composerDispatch({
      type: 'MIRROR_INSTANCE',
      instanceId,
      mirroredPads,
      boundingBox: instance.boundingBox,
    });
  }, [composerWorkspace.placedInstances, dispatch, occupiedPads, state.workingLayout, state.activeLayout, state.soundStreams, toast, refuseEdit]);

  // Compute highlighted stream IDs for the selected instance (for timeline sync)
  const highlightedStreamIds = useMemo(() => {
    if (!composerWorkspace.selectedInstanceId) return undefined;
    const instance = composerWorkspace.placedInstances.find(
      i => i.id === composerWorkspace.selectedInstanceId
    );
    if (!instance) return undefined;
    const ids = new Set<string>();
    for (const lane of instance.lanes) {
      ids.add(lane.id);
    }
    return ids;
  }, [composerWorkspace.selectedInstanceId, composerWorkspace.placedInstances]);

  // The layout on screen and its own plan (S3.2): a read-only inspected layout
  // shows through layoutOverride with its plan from the cache.
  const shown = resolveInspectedLayout(state);
  const displayedCandidate = getDisplayedCandidate(state);
  const assignments = displayedCandidate?.executionPlan.fingerAssignments;

  // The trace on screen (T33): the reducer keeps state.moveHistory,
  // iterationTrace, moveHistoryStopReason and traceSubject on the inspected
  // candidate's trace, else the run's candidate A's or the promoted one's.
  // A step of it replays on the grid, read-only.
  const activeTrace = getActiveTrace(state);
  const debuggerIteration = (activeTrace && state.moveHistoryIndex !== null)
    ? activeTrace[state.moveHistoryIndex]
    : undefined;

  const currentLayoutOverride = debuggerIteration
    ? debuggerIteration.stateBefore.layout
    : shown.readOnly ? shown.layout : undefined;

  // Sounds but nothing on the grid: the state bar says how to place them (T44).
  const { importFiles } = useLaneImport();
  const displayedPadCount = Object.keys((state.workingLayout ?? state.activeLayout).padToVoice).length;
  const nothingPlaced = state.soundStreams.length > 0 && displayedPadCount === 0 && !currentLayoutOverride;
  // "Place as in Drum Rack": what it would place, and a toast that says what it did
  // and which Sounds it had to leave (a note off the 64 pads, or two Sounds on one note).
  const drumRackPlan = useMemo(
    () => drumRackPlacementFor(state),
    [state.soundStreams, state.workingLayout, state.activeLayout, state.instrumentConfig.bottomLeftNote],
  );
  const handlePlaceAsInDrumRack = useCallback(() => {
    dispatch({ type: 'PLACE_AS_IN_DRUM_RACK' });
    toast.show({ message: drumRackPlacementSummary(drumRackPlan) });
  }, [dispatch, toast, drumRackPlan]);
  // The Sound armed for click-to-place (T62), and whether a click would move it.
  const armedStream = state.armedStreamId ? state.soundStreams.find(s => s.id === state.armedStreamId) ?? null : null;
  const armedStreamPlaced = !!armedStream
    && Object.values((state.workingLayout ?? state.activeLayout).padToVoice).some(v => v.id === armedStream.id);

  // Wrap generateFull to auto-open analysis after generation
  const handleGenerate = useCallback(async (mode?: Parameters<typeof generateFull>[0]) => {
    await generateFull(mode);
  }, [generateFull]);

  const handleToggleCompare = useCallback((id: string) => {
    setSelectedForCompare(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // The compare set is derived from current ids (T08): deleted, promoted or
  // regenerated candidates drop out, and Compare needs two distinct layouts.
  const compareIds = useMemo(
    () => liveCompareIds(selectedForCompare, state),
    [selectedForCompare, state.candidates, state.activeLayout], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const compareEnabled = canCompare(compareIds, state);
  // Said next to the disabled Compare button (T31).
  const compareDisabledReason = compareEnabled ? null
    : state.candidates.length === 0 ? 'Generate candidates first'
    : compareIds.length < 2 ? 'Tick 2 layouts to compare'
    : 'The ticked layouts are the same';
  const liveCompareSet = useMemo(() => new Set(compareIds), [compareIds]);
  useEffect(() => {
    if (compareIds.length !== selectedForCompare.size) setSelectedForCompare(new Set(compareIds));
  }, [compareIds, selectedForCompare.size]);
  useEffect(() => {
    if (compareModalOpen && !compareEnabled) setCompareModalOpen(false);
  }, [compareModalOpen, compareEnabled]);

  const handleOpenCompare = useCallback(() => {
    if (compareEnabled) setCompareModalOpen(true);
  }, [compareEnabled]);

  // A saved variant is shown straight away (T29): the Layouts tab opens and
  // its card scrolls into view once it has rendered.
  const [revealVariantId, setRevealVariantId] = useState<string | null>(null);
  const handleVariantSaved = useCallback((variantId: string) => {
    openPanel('right');
    setRightTab('layouts');
    setRevealVariantId(variantId);
  }, [openPanel]);
  useEffect(() => {
    if (!revealVariantId) return;
    const card = document.querySelector(`[data-variant-id="${revealVariantId}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest' });
    setRevealVariantId(null);
  }, [revealVariantId, state.savedVariants, rightTab]);

  return (
    <EventsNavigationProvider value={eventsNavigation}>
    <div className="editor-studio h-full flex flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* ─── Top Toolbar ──────────────────────────────────────── */}
      <WorkspaceToolbar
        onNavigateLibrary={() => { saveNow(); navigate('/'); }}
        onOpenRoute={() => navigate('route')}
        generateFull={handleGenerate}
        cancelGeneration={cancelGeneration}
        generationProgress={generationProgress}
        analysisPhase={analysisPhase}
        canGenerate={canGenerate}
        generateDisabledReason={generateDisabledReason ?? null}
        compareCount={compareEnabled ? compareIds.length : 0}
        compareDisabledReason={compareDisabledReason}
        onCompare={handleOpenCompare}
        onCalculateCost={() => calculateCost(state.costToggles)}
        hasAssignment={!!assignments?.length}
        saveStatus={saveStatus}
        onSave={saveNow}
        onExport={handleExport}
        onOpenShortcuts={openShortcuts}
      />

      {/* ─── Error Banner ─────────────────────────────────────── */}
      {state.error && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-pf-md bg-red-500/8 border border-red-500/20 text-red-400 text-pf-sm flex items-center justify-between">
          <span>{state.error}</span>
          <button
            className="ml-2 text-red-500/60 hover:text-red-400 transition-colors"
            onClick={() => dispatch({ type: 'SET_ERROR', payload: null })}
          >
            &times;
          </button>
        </div>
      )}

      {/* ─── Main Body: 3-column ──────────────────────────────── */}
      <div ref={setBodyEl} className="flex-1 flex overflow-hidden p-2.5 gap-0 min-h-0">
        {/* Left Column: Tabbed Sounds / Events */}
        <div data-testid="left-panel" className="flex-shrink-0 flex flex-col transition-all" style={{ width: shownLeftWidth }}>
          {leftHidden ? (
            <button
              data-testid="left-panel-expand"
              className="flex flex-col items-center gap-3 py-4 w-full cursor-pointer hover:bg-[var(--bg-hover)] rounded-pf-lg transition-colors h-full"
              onClick={() => openPanel('left')}
              title={rehearseView ? 'Expand sidebar (leaves the Rehearse view)' : 'Expand sidebar'}
            >
              <span className="text-pf-xs text-[var(--text-tertiary)]" style={{ writingMode: 'vertical-lr' }}>
                {leftTab === 'sounds' ? 'Sounds' : leftTab === 'events' ? 'Events' : 'Presets'}
              </span>
              <span className="text-pf-xs text-[var(--text-tertiary)]">&#9656;</span>
            </button>
          ) : (
            <div className="glass-panel flex flex-col flex-1 min-h-0">
              {/* Tab header */}
              <div className="flex items-center border-b border-[var(--border-subtle)] flex-shrink-0">
                <button
                  className={`pf-tab flex-1 text-center ${leftTab === 'sounds' ? 'active' : ''}`}
                  onClick={() => setLeftTab('sounds')}
                >
                  <Waves size={15} aria-hidden="true" /> Sounds
                </button>
                <button
                  className={`pf-tab flex-1 text-center ${leftTab === 'events' ? 'active' : ''}`}
                  onClick={() => setLeftTab('events')}
                >
                  <ListMusic size={15} aria-hidden="true" /> Events
                </button>
                <button
                  className={`pf-tab flex-1 text-center ${leftTab === 'presets' ? 'active' : ''}`}
                  onClick={() => setLeftTab('presets')}
                >
                  <Library size={15} aria-hidden="true" /> Presets
                </button>
                <button
                  className="w-7 h-7 flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors text-pf-xs flex-shrink-0 rounded-pf-sm"
                  onClick={() => setLeftCollapsed(true)}
                  title="Collapse sidebar"
                >
                  &#9666;
                </button>
              </div>

              {/* Tab content */}
              <div className={`overflow-y-auto flex-1 min-h-0 ${leftTab === 'presets' ? '' : 'p-2.5'}`}>
                {leftTab === 'sounds' ? (
                  <VoicePalette />
                ) : leftTab === 'events' ? (
                  <EventsPanel />
                ) : (
                  <PresetLibraryPanel
                    selectedPresetId={selectedPresetId}
                    onSelectPreset={(id) => {
                      setSelectedPresetId(id);
                      if (id) composerDispatch({ type: 'SELECT_INSTANCE', instanceId: null });
                    }}
                    mirroredPresets={mirroredPresets}
                    onToggleMirror={handleToggleMirror}
                    placedInstances={composerWorkspace.placedInstances}
                    selectedInstanceId={composerWorkspace.selectedInstanceId}
                    onSelectInstance={(id) => {
                      composerDispatch({ type: 'SELECT_INSTANCE', instanceId: id });
                      if (id) setSelectedPresetId(null);
                    }}
                    onDragStartPreset={handleDragStartPreset}
                    onDragEndPreset={handleDragEndPreset}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Left resize handle */}
        {!leftHidden && (
          <div
            data-testid="left-panel-handle"
            className="flex-shrink-0 cursor-col-resize group flex items-center justify-center hover:bg-[var(--accent-muted)] transition-colors rounded-sm"
            style={{ width: RESIZE_HANDLE_WIDTH }}
            onMouseDown={e => handleResizeStart('left', e)}
          >
            <div className="w-px h-8 bg-[var(--border-subtle)] group-hover:bg-[var(--accent-primary)] transition-colors rounded-full" />
          </div>
        )}

        {/* Center Column: Grid, splitter and the Timeline | Composer drawer */}
        <div ref={setCenterEl} className="flex-1 flex flex-col min-w-0 min-h-0 px-0.5 overflow-hidden">
          {/* Grid region: measured, and the pads sized to fit it (T04) */}
          <div ref={gridRegionRef} data-testid="grid-region" className="relative flex-1 min-h-0 overflow-hidden">
            <InteractiveGrid
              padSize={padSize}
              stateBar={(
                <LayoutStateBar
                  scoring={inspectedScoring}
                  onVariantSaved={handleVariantSaved}
                  hint={armedStream
                    ? (
                      <ArmedSoundHint
                        name={armedStream.name}
                        color={armedStream.color}
                        placed={armedStreamPlaced}
                        onStop={() => dispatch({ type: 'ARM_SOUND', payload: null })}
                      />
                    )
                    : nothingPlaced
                    ? (
                      <NothingPlacedHint
                        soundCount={state.soundStreams.length}
                        drumRackCount={drumRackPlan.placements.length}
                        onPlaceAsInDrumRack={handlePlaceAsInDrumRack}
                        onSuggest={() => dispatch({ type: 'SUGGEST_STARTING_LAYOUT' })}
                      />
                    )
                    : undefined}
                />
              )}
              assignments={assignments}
              layoutOverride={currentLayoutOverride}
              momentView={viewSettings.momentView}
              dock={<MomentDock />}
              dockPlacement={dockPlacement}
              voiceConstraints={state.voiceConstraints}
              gridLabels={viewSettings.gridLabels}
              highlightedInstancePads={highlightedInstancePads}
              onPresetDrop={handlePresetDrop}
              dragPreview={dragPreview}
              onGridDragOver={handleGridDragOver}
              onGridDragLeave={handleGridDragLeave}
              debuggerIteration={debuggerIteration}
            />
            {/* The staged empty state (T44): the ways in, at the grid. */}
            {state.soundStreams.length === 0 && (
              <GridStartCard
                onImportFiles={files => { void importFiles(files); }}
                onBuildPattern={() => openDrawerTab('composer')}
                onRejectedFiles={names => toast.show({ message: `Only MIDI files (.mid, .midi) can be imported: ${names.join(', ')}` })}
              />
            )}
          </div>

          <DrawerSplitter
            height={drawerHeight ?? DRAWER_HEAD_HEIGHT}
            maxHeight={maxDrawerHeight(centerHeight, gridMin)}
            minHeight={minDrawerHeight(centerHeight, gridMin)}
            collapsed={drawerCollapsed}
            onResize={(height, commit) => {
              const next = { height, collapsed: false };
              if (commit) commitDrawerPrefs(next);
              else setDrawerPrefs(next);
            }}
            onReset={() => commitDrawerPrefs({ height: null, collapsed: false })}
            onToggleCollapsed={() => setDrawerCollapsed(!drawerCollapsed)}
          />

          {/* The transport, then Timeline / Composer — tabbed view */}
          <div
            data-testid="bottom-drawer"
            className="flex-shrink-0 glass-panel overflow-hidden flex flex-col"
            style={{ height: drawerHeight, minHeight: DRAWER_HEAD_HEIGHT }}
          >
            {/* The workspace's transport, above the tabs (S4.3a): shown whichever tab is, and collapsed too. */}
            <TransportBar />
            {/* Tab bar */}
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] flex-shrink-0 px-1" style={{ height: DRAWER_TAB_BAR_HEIGHT }}>
              <button
                data-testid="drawer-tab-timeline"
                className={`pf-tab ${timelineTab === 'timeline' ? 'active' : ''}`}
                onClick={() => openDrawerTab('timeline')}
              >
                Timeline
              </button>
              <button
                data-testid="drawer-tab-composer"
                className={`pf-tab ${timelineTab === 'composer' ? 'active' : ''}`}
                onClick={() => openDrawerTab('composer')}
              >
                Composer
              </button>
              <div ref={setDrawerToolbarSlot} data-testid="drawer-toolbar" className="flex-1 min-w-0 flex items-center justify-end overflow-x-auto overflow-y-hidden" />
              {/* The Rehearse view (S4.4, F7-03), beside the drawer's own collapse: both give the grid room. */}
              <ToggleButton
                testId="rehearse-view"
                pressed={rehearseView}
                onPressedChange={setRehearseView}
                icon={<Maximize2 size={12} />}
                label="Rehearse view"
                title={rehearseView
                  ? 'Rehearse view: the side panels are collapsed · click to bring them back'
                  : 'Rehearse view: collapse both side panels, so the grid, the inspector and the timeline get the room. Nothing else changes'}
                className="h-7 flex-shrink-0"
              />
              <button
                data-testid="drawer-collapse"
                className="w-7 h-7 flex items-center justify-center rounded-pf-sm text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors"
                onClick={() => setDrawerCollapsed(!drawerCollapsed)}
                aria-expanded={!drawerCollapsed}
                aria-label={drawerCollapsed ? 'Expand the timeline drawer' : 'Collapse the timeline drawer'}
                title={drawerCollapsed ? 'Expand the drawer' : 'Collapse the drawer (the grid gets the room)'}
              >
                {drawerCollapsed ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              </button>
            </div>
            {/* Tab content. Both tabs stay mounted, so a tab switch never stops
                playback or drops a pending Composer edit (T60, T67); the
                inactive one is hidden and inert, and so are both while the
                drawer is collapsed. */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <DrawerPanel tab="timeline" active={timelineTab === 'timeline' && !drawerCollapsed}>
                <DrawerToolbarSlot.Provider value={drawerToolbarSlot}>
                  <UnifiedTimeline
                    highlightedStreamIds={highlightedStreamIds}
                    isVisible={timelineTab === 'timeline' && !drawerCollapsed}
                  />
                </DrawerToolbarSlot.Provider>
              </DrawerPanel>
              <DrawerPanel tab="composer" active={timelineTab === 'composer' && !drawerCollapsed} className="overflow-auto">
                <WorkspacePatternStudio isActive={timelineTab === 'composer' && !drawerCollapsed} />
              </DrawerPanel>
            </div>
          </div>
        </div>

        {/* Right resize handle: like the left one, not while the panel is hidden, or a drag
            on it would start from width 0 and bring the panel back at its minimum (P4 audit). */}
        {!rightHidden && (
          <div
            data-testid="right-panel-handle"
            className="flex-shrink-0 cursor-col-resize group flex items-center justify-center hover:bg-[var(--accent-muted)] transition-colors rounded-sm"
            style={{ width: RESIZE_HANDLE_WIDTH }}
            onMouseDown={e => handleResizeStart('right', e)}
          >
            <div className="w-px h-8 bg-[var(--border-subtle)] group-hover:bg-[var(--accent-primary)] transition-colors rounded-full" />
          </div>
        )}

        {/* Right Column: Tabbed Costs / Layouts */}
        <div data-testid="right-panel" className="flex-shrink-0 flex flex-col min-h-0 transition-all" style={{ width: shownRightWidth }}>
          {rightHidden ? (
            <button
              data-testid="right-panel-expand"
              className="flex flex-col items-center gap-3 py-4 w-full cursor-pointer hover:bg-[var(--bg-hover)] rounded-pf-lg transition-colors h-full"
              onClick={() => openPanel('right')}
              title={rehearseView ? 'Expand sidebar (leaves the Rehearse view)' : 'Expand sidebar'}
            >
              <span className="text-pf-xs text-[var(--text-tertiary)]" style={{ writingMode: 'vertical-lr' }}>
                {rightTab === 'costs' ? 'Costs' : 'Layouts'}
              </span>
              <span className="text-pf-xs text-[var(--text-tertiary)]">&#9666;</span>
            </button>
          ) : (
            <div className="glass-panel flex flex-col flex-1 min-h-0">
              {/* Tab header */}
              <div className="flex items-center border-b border-[var(--border-subtle)] flex-shrink-0">
                <button
                  className={`pf-tab flex-1 text-center ${rightTab === 'costs' ? 'active' : ''}`}
                  onClick={() => setRightTab('costs')}
                >
                  <BarChart3 size={15} aria-hidden="true" /> Costs
                </button>
                <button
                  className={`pf-tab flex-1 text-center ${rightTab === 'layouts' ? 'active' : ''}`}
                  onClick={() => setRightTab('layouts')}
                >
                  <LayoutGrid size={15} aria-hidden="true" /> Layouts
                </button>
                <button
                  className="w-7 h-7 flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors text-pf-xs flex-shrink-0 rounded-pf-sm"
                  onClick={() => setRightCollapsed(true)}
                  title="Collapse sidebar"
                >
                  &#9656;
                </button>
              </div>

              {/* Tab content */}
              <div className="overflow-y-auto flex-1 min-h-0">
                {rightTab === 'costs' ? (
                  inspectorPreset ? (
                    <PresetInspector
                      preset={inspectorPreset.preset}
                      instance={inspectorPreset.instance}
                      onRemoveInstance={handleRemoveInstance}
                      onMirrorInstance={handleMirrorInstance}
                    />
                  ) : (
                    <PerformanceCostsPanel />
                  )
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <ActiveLayoutSummary />
                    <LayoutOptionsPanel
                      selectedForCompare={liveCompareSet}
                      compareEnabled={compareEnabled}
                      onToggleCompare={handleToggleCompare}
                      onCompare={handleOpenCompare}
                      onRetryGenerate={handleGenerate}
                      onVariantSaved={handleVariantSaved}
                    />
                    {hasTraceOnScreen(state) && (
                      <div className="p-2.5">
                        {/* A new candidate's trace starts unfiltered and collapsed. */}
                        <MoveTracePanel
                          key={state.traceSubject?.candidateId ?? 'trace'}
                          moves={state.moveHistory}
                          trace={state.iterationTrace}
                          stopReason={state.moveHistoryStopReason}
                          subject={state.traceSubject}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ─── Compare Modal ────────────────────────────────────── */}
      {compareModalOpen && (
        <CompareModal
          candidateIds={compareIds}
          onClose={() => setCompareModalOpen(false)}
        />
      )}

      {/* ─── Keyboard and mouse ('?') ─────────────────────────── */}
      {shortcutsOpen && <ShortcutSheet onClose={() => setShortcutsOpen(false)} />}
    </div>
    </EventsNavigationProvider>
  );
}
