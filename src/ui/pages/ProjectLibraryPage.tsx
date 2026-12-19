/**
 * ProjectLibraryPage: the Library, where projects start and are reopened.
 *
 * "Import MIDI" accepts a
 * MIDI file (a new project named after it, nothing placed) or a PushFlow
 * project file, recognised by content. "Open demo project" does the same with
 * the bundled TEST MIDI 1. The hero is the project opened last; every card
 * shows real data only, a thumbnail of the layout the project opens on, and
 * one "⋯" menu (Rename, Duplicate, Export, Delete with a 10 s Undo).
 *
 * Uses IndexedDB for project listing (async), with localStorage fallback.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Upload, Search, Headphones, Play, LayoutGrid } from 'lucide-react';
import { type ProjectState } from '../state/projectState';
import {
  listProjectsAsync,
  saveProjectAsync,
  loadProjectAsync,
  exportProjectToFile,
  importProjectFromFile,
  listBackedUpProjectIds,
  downloadProjectBackup,
  renameProjectAsync,
  duplicateProjectAsync,
  deleteProjectWithUndo,
  restoreDeletedProject,
  type ProjectLibraryEntry,
} from '../persistence/projectStorage';
import {
  DEMO_PROJECT_NAME,
  fetchDemoMidi,
  newProjectState,
  pickedFileKind,
  projectFromMidiFiles,
} from '../persistence/newProject';
import { lastOpenedProject } from '../persistence/projectIndex';
import { generateId } from '../../utils/idGenerator';
import { uniqueName } from '../../utils/uniqueName';
import { saveSerializedLoopState } from '../persistence/loopStorage';
import { useToast } from '../components/shared/Toast';

import { Banner, LibraryNav, PracticePicks } from '../performance/Discovery';
import { ProjectHero } from '../components/Homepage/ProjectHero';
import { ProjectCard } from '../components/Homepage/ProjectCard';
import { type ProjectMenuActions } from '../components/Homepage/ProjectMenu';
import { QuickActionsCard } from '../components/Homepage/QuickActionsCard';
import { LibraryStatsCard } from '../components/Homepage/LibraryStatsCard';

const DELETE_UNDO_MS = 10_000;

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : 'unknown error');

export function ProjectLibraryPage() {
  const navigate = useNavigate();
  const [savedProjects, setSavedProjects] = useState<ProjectLibraryEntry[]>([]);
  const [projectStates, setProjectStates] = useState<Map<string, ProjectState>>(new Map());
  const [backedUpIds, setBackedUpIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const toast = useToast();

  // Load project list from IndexedDB
  const refreshProjects = useCallback(async () => {
    try {
      const entries = await listProjectsAsync();
      setSavedProjects(entries);

      // Load full states for thumbnails
      const stateMap = new Map<string, ProjectState>();
      for (const entry of entries) {
        try {
          const state = await loadProjectAsync(entry.id);
          if (state) stateMap.set(entry.id, state);
        } catch {
          // Skip failed loads
        }
      }
      setProjectStates(stateMap);
      // After the loads above, which back up and migrate old records.
      try {
        setBackedUpIds(await listBackedUpProjectIds());
      } catch {
        setBackedUpIds(new Set());
      }
    } catch (err) {
      console.error('Failed to load projects:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  // The hero is the project opened last; the grid lists the rest (or, while
  // searching, every match), most recently opened or created first.
  const heroProject = useMemo(() => lastOpenedProject(savedProjects), [savedProjects]);
  const gridProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) return savedProjects.filter(p => p.name.toLowerCase().includes(q));
    return savedProjects.filter(p => p.id !== heroProject?.id);
  }, [savedProjects, searchQuery, heroProject]);

  // ---- Starting projects ----

  const handleNewProject = useCallback(async (queryParams: string = '') => {
    const state = newProjectState();
    await saveProjectAsync(state);
    navigate(`/project/${state.id}${queryParams}`);
  }, [navigate]);

  /** A new project from MIDI files (the picked file, or the demo), saved and opened with nothing placed. */
  const startFromMidi = useCallback(async (files: File[], name?: string) => {
    const { state, importedCount } = await projectFromMidiFiles(files, name);
    await saveProjectAsync(state);
    toast.show({ message: `Created "${state.name}" · ${importedCount} ${importedCount === 1 ? 'Sound' : 'Sounds'}, nothing placed yet` });
    navigate(`/project/${state.id}`);
  }, [navigate, toast]);

  const handleOpenDemo = useCallback(async () => {
    setImportError(null);
    setBusy('Opening the demo project…');
    try {
      await startFromMidi([await fetchDemoMidi()], DEMO_PROJECT_NAME);
    } catch (err) {
      setImportError(`The demo project couldn't be opened: ${errorText(err)}`);
    } finally {
      setBusy(null);
    }
  }, [startFromMidi]);

  const importProjectFile = useCallback(async (file: File) => {
    const result = await importProjectFromFile(file);
    if (!result.ok) {
      setImportError(`"${file.name}" isn't a PushFlow project file PushFlow can read (${result.error}).`);
      return;
    }
    // Never overwrite an existing project on import: a colliding id gets a new
    // one, and the copy a numbered name.
    let state = result.state;
    const existing = await loadProjectAsync(state.id);
    if (existing) {
      state = { ...state, id: generateId('proj'), name: uniqueName(state.name, savedProjects.map(p => p.name)) };
    }
    // Imported, not opened yet.
    await saveProjectAsync({ ...state, lastOpenedAt: '' });
    // The Composer's pattern travels with the file; put it back under the
    // imported project's id (which may be new).
    if (result.composerPattern) saveSerializedLoopState(state.id, result.composerPattern);
    await refreshProjects();
    const id = state.id;
    toast.show({ message: `Imported "${state.name}"`, action: { label: 'Open', onClick: () => navigate(`/project/${id}`) } });
  }, [refreshProjects, savedProjects, toast, navigate]);

  const handleImportFile = useCallback(async (file: File) => {
    setImportError(null);
    setBusy(`Importing "${file.name}"…`);
    try {
      const kind = await pickedFileKind(file);
      if (kind === 'midi') {
        try {
          await startFromMidi([file]);
        } catch (err) {
          setImportError(`"${file.name}" couldn't be read as MIDI: ${errorText(err)}`);
        }
      } else if (kind === 'project') {
        await importProjectFile(file);
      } else {
        setImportError(`"${file.name}" isn't a MIDI file (.mid or .midi) or a PushFlow project file (.pushflow.json).`);
      }
    } finally {
      setBusy(null);
    }
  }, [startFromMidi, importProjectFile]);

  // ---- One menu for the hero and the cards ----

  const handleRenameDone = useCallback(async (entry: ProjectLibraryEntry, name: string | null) => {
    setRenamingId(null);
    if (!name || name === entry.name) return;
    await renameProjectAsync(entry.id, name);
    await refreshProjects();
  }, [refreshProjects]);

  const handleDuplicate = useCallback(async (entry: ProjectLibraryEntry) => {
    const copyId = await duplicateProjectAsync(entry.id, savedProjects.map(p => p.name));
    if (!copyId) return;
    await refreshProjects();
    toast.show({ message: `Duplicated "${entry.name}"`, action: { label: 'Open', onClick: () => navigate(`/project/${copyId}`) } });
  }, [savedProjects, refreshProjects, toast, navigate]);

  const handleExportProject = useCallback(async (id: string) => {
    const state = projectStates.get(id) ?? await loadProjectAsync(id);
    if (!state) return;
    // The file carries the Composer's pattern too (it lives in localStorage
    // until P8 moves it into the project), and the toast says so (T57).
    const { composerPatternIncluded } = exportProjectToFile(state);
    toast.show({ message: composerPatternIncluded ? 'Exported · Composer pattern included' : 'Exported' });
  }, [projectStates, toast]);

  // Deleting acts at once; Undo within 10 s puts the stored record back
  // exactly (same id, layouts and variants), with its backups (T53).
  const handleDeleteProject = useCallback(async (entry: ProjectLibraryEntry) => {
    const deleted = await deleteProjectWithUndo(entry.id);
    if (!deleted) return;
    await refreshProjects();
    toast.show({
      message: `Deleted "${entry.name}"`,
      durationMs: DELETE_UNDO_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          void restoreDeletedProject(deleted).then(async () => {
            await refreshProjects();
            toast.show({ message: `Restored "${entry.name}"` });
          });
        },
      },
    });
  }, [refreshProjects, toast]);

  const actionsFor = (entry: ProjectLibraryEntry): ProjectMenuActions => ({
    onRename: () => setRenamingId(entry.id),
    onDuplicate: () => { void handleDuplicate(entry); },
    onExport: () => { void handleExportProject(entry.id); },
    onDownloadBackup: backedUpIds.has(entry.id) ? () => { void downloadProjectBackup(entry.id, entry.name); } : undefined,
    onDelete: () => { void handleDeleteProject(entry); },
  });

  // ---- Render ----

  if (loading) {
    return (
      <div className="max-w-[1600px] mx-auto py-12 text-center px-8">
        <p className="text-sm text-[var(--text-secondary)] font-body">Loading projects...</p>
      </div>
    );
  }

  return (
    <div className="pd-home pd-projects">
      <LibraryNav projects>
          <input
            ref={importInputRef}
            type="file"
            data-testid="library-import-input"
            accept=".mid,.midi,audio/midi,audio/x-midi,.json,application/json"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            data-testid="library-import-midi"
            onClick={() => importInputRef.current?.click()}
            className="pd-action pd-neutral" aria-label="Import MIDI"
            title="Start a project from a MIDI file (.mid, .midi), or import a PushFlow project file"
          >
            <Upload size={16} aria-hidden="true" />
            <span>Import MIDI</span>
          </button>
          <button
            type="button"
            onClick={() => { void handleNewProject(); }}
            className="pd-action pd-go" aria-label="New project"
          >
            <Plus size={16} aria-hidden="true" />
            <span>New project</span>
          </button>
      </LibraryNav>
      <main className="pd-container">

      {busy && (
        <p role="status" className="text-pf-sm text-[var(--text-secondary)]">{busy}</p>
      )}

      {importError && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3 flex items-center justify-between gap-4">
          <p className="text-pf-sm text-red-200">{importError}</p>
          <button
            type="button"
            className="text-red-200 hover:text-white text-pf-sm"
            onClick={() => setImportError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ---- Hero: the project opened last ---- */}
      {heroProject ? (
        <ProjectHero
          project={heroProject}
          projectState={projectStates.get(heroProject.id) ?? null}
          renaming={renamingId === heroProject.id}
          onRenameDone={name => { void handleRenameDone(heroProject, name); }}
          onOpen={() => navigate(`/project/${heroProject.id}`)}
          actions={actionsFor(heroProject)}
        />
      ) : (
        <div data-testid="library-welcome">
          <Banner>
            <span className="pd-kicker"><Headphones size={17} />Finger drumming</span>
            <h1>Welcome to PushFlow</h1>
            <p>Learn to play a song on the pads, or import your own MIDI and build a custom layout.</p>
            <div className="pd-actions">
              <button type="button" onClick={() => navigate('/performances')} className="pd-action pd-go">
                <LayoutGrid size={16} aria-hidden="true" /> Explore songs
              </button>
              <button type="button" onClick={() => { void handleOpenDemo(); }} className="pd-action pd-secondary">
                <Play size={15} fill="currentColor" aria-hidden="true" /> Open demo project
              </button>
            </div>
          </Banner>
          <PracticePicks />
        </div>
      )}

      <div className={savedProjects.length ? "grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8 mt-9" : "pd-shortcuts"}>
        {!!savedProjects.length && <div>
          <div className="pd-browse">
            <h2>{searchQuery.trim() ? 'Search results' : 'Your projects'}</h2>
            <label className="pd-search"><Search size={16} />
              <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search projects" aria-label="Search projects" />
            </label>
          </div>
          {gridProjects.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {gridProjects.map(entry => (
                <ProjectCard
                  key={entry.id}
                  project={entry}
                  projectState={projectStates.get(entry.id) ?? null}
                  renaming={renamingId === entry.id}
                  onRenameDone={name => { void handleRenameDone(entry, name); }}
                  onOpen={() => navigate(`/project/${entry.id}`)}
                  actions={actionsFor(entry)}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-12 text-center">
              <p className="text-pf-sm text-[var(--text-tertiary)] font-body">
                {searchQuery.trim()
                  ? 'No projects match your search.'
                  : 'No other projects yet. Import a MIDI file or start a new project to see it here.'}
              </p>
            </div>
          )}
        </div>}

        {/* Sidebar */}
        <div className="space-y-6">
          {!!savedProjects.length && <LibraryStatsCard projects={savedProjects} />}
          <QuickActionsCard
            onNewProject={handleNewProject}
            onOpenDemo={() => { void handleOpenDemo(); }}
            onNavigate={navigate}
            heroProjectId={heroProject?.id}
          />
        </div>
      </div>
      </main>
    </div>
  );
}
