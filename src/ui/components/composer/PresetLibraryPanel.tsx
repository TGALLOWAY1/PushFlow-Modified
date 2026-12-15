/**
 * PresetLibraryPanel.
 *
 * Browsable library of ComposerPresets.
 * Appears in the left panel "Presets" tab.
 * Supports search, CRUD, and drag-to-workspace.
 */

import { useState, useCallback, useEffect } from 'react';
import { type ComposerPreset, type PlacedPresetInstance } from '../../../types/composerPreset';
import {
  loadComposerPresets,
  deleteComposerPreset,
  duplicateComposerPreset,
  renameComposerPreset,
} from '../../persistence/composerPresetStorage';
import { PresetCard } from './PresetCard';

interface PresetLibraryPanelProps {
  selectedPresetId?: string | null;
  onSelectPreset?: (presetId: string | null) => void;
  /** Set of preset IDs currently toggled to mirrored state. */
  mirroredPresets?: Set<string>;
  onToggleMirror?: (presetId: string) => void;
  /** Currently placed instances in the workspace. */
  placedInstances?: PlacedPresetInstance[];
  /** Currently selected placed instance ID. */
  selectedInstanceId?: string | null;
  /** Callback to select a placed instance. */
  onSelectInstance?: (instanceId: string | null) => void;
  /** Notify parent when preset drag starts (for ghost preview). */
  onDragStartPreset?: (presetId: string, isMirrored: boolean) => void;
  /** Notify parent when preset drag ends. */
  onDragEndPreset?: () => void;
}

export function PresetLibraryPanel({
  selectedPresetId,
  onSelectPreset,
  mirroredPresets,
  onToggleMirror,
  placedInstances = [],
  selectedInstanceId,
  onSelectInstance,
  onDragStartPreset,
  onDragEndPreset,
}: PresetLibraryPanelProps) {
  const [presets, setPresets] = useState<ComposerPreset[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  // Load presets from localStorage
  useEffect(() => {
    setPresets(loadComposerPresets());
  }, [refreshKey]);

  // Listen for storage events (other tabs) and custom refresh events
  useEffect(() => {
    const handleStorage = () => setRefreshKey(k => k + 1);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('composer-presets-changed', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('composer-presets-changed', handleStorage);
    };
  }, []);

  const refresh = useCallback(() => {
    setRefreshKey(k => k + 1);
    window.dispatchEvent(new Event('composer-presets-changed'));
  }, []);

  const handleDelete = useCallback((presetId: string) => {
    if (!window.confirm('Delete this preset?')) return;
    deleteComposerPreset(presetId);
    if (selectedPresetId === presetId) {
      onSelectPreset?.(null);
    }
    refresh();
  }, [selectedPresetId, onSelectPreset, refresh]);

  const handleDuplicate = useCallback((presetId: string) => {
    duplicateComposerPreset(presetId);
    refresh();
  }, [refresh]);

  const handleRename = useCallback((presetId: string) => {
    const preset = presets.find(p => p.id === presetId);
    if (!preset) return;
    const newName = window.prompt('Rename preset:', preset.name);
    if (!newName || newName === preset.name) return;
    renameComposerPreset(presetId, newName);
    refresh();
  }, [presets, refresh]);

  const handleSelect = useCallback((presetId: string) => {
    onSelectPreset?.(selectedPresetId === presetId ? null : presetId);
  }, [selectedPresetId, onSelectPreset]);

  // Filter by search query
  const filteredPresets = searchQuery.trim()
    ? presets.filter(p =>
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.tags.some(t => t.toLowerCase().includes(searchQuery.toLowerCase()))
      )
    : presets;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-default/50">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-semibold text-text-secondary">Composer Presets</span>
          <span className="text-[10px] text-text-tertiary">{presets.length}</span>
        </div>
        <input
          type="text"
          placeholder="Search presets..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="w-full px-2 py-1 text-xs bg-bg-card border border-border-default rounded text-text-secondary placeholder-gray-600"
        />
      </div>

      {/* Preset list */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-2">
        {filteredPresets.length === 0 ? (
          <div className="text-center py-8">
            <div className="text-xs text-text-tertiary mb-1">
              {searchQuery ? 'No matching presets' : 'No presets yet'}
            </div>
            <div className="text-[10px] text-text-tertiary">
              {searchQuery
                ? 'Try a different search'
                : 'Use "Save Preset" in the Composer to create one'}
            </div>
          </div>
        ) : (
          filteredPresets.map(preset => (
            <PresetCard
              key={preset.id}
              preset={preset}
              isSelected={selectedPresetId === preset.id}
              isMirrored={mirroredPresets?.has(preset.id) ?? false}
              onSelect={handleSelect}
              onDelete={handleDelete}
              onDuplicate={handleDuplicate}
              onRename={handleRename}
              onToggleMirror={onToggleMirror}
              onDragStartPreset={onDragStartPreset}
              onDragEndPreset={onDragEndPreset}
            />
          ))
        )}
      </div>

      {/* Placed Instances Section */}
      {placedInstances.length > 0 && (
        <div className="border-t border-border-default/50 px-3 py-2">
          <div className="text-[10px] text-text-tertiary font-medium mb-1.5">
            Placed ({placedInstances.length})
          </div>
          <div className="space-y-1">
            {placedInstances.map(inst => (
              <button
                key={inst.id}
                className={`w-full text-left px-2 py-1 rounded text-[10px] transition-colors ${
                  selectedInstanceId === inst.id
                    ? 'bg-violet-900/30 text-violet-300 border border-violet-500/30'
                    : 'bg-bg-card/30 text-text-secondary border border-transparent hover:border-border-default'
                }`}
                onClick={() => {
                  onSelectInstance?.(selectedInstanceId === inst.id ? null : inst.id);
                  onSelectPreset?.(null);
                }}
              >
                <span className="truncate">{inst.presetName}</span>
                <span className="text-text-tertiary ml-1">
                  ({inst.anchorRow},{inst.anchorCol})
                  {inst.isMirrored && ' mirrored'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Footer hint */}
      <div className="px-3 py-1.5 border-t border-border-default/30">
        <div className="text-[10px] text-text-tertiary">
          Drag a preset onto the grid to place it
        </div>
      </div>
    </div>
  );
}
