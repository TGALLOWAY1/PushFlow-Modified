/** Song positions are absolute integer PPQ ticks. Bar ranges are zero-based, half open. */
export type Family = 'drums' | 'cymbals' | 'bass' | 'melodic' | 'fx';
export type VoiceRole =
  | 'kick'
  | 'snare'
  | 'percussion'
  | 'hat'
  | 'crash'
  | 'sub'
  | 'bass'
  | 'lead'
  | 'chord'
  | 'chop'
  | 'fx';
export interface Sound {
  id: string;
  name: string;
  family: Family;
  kind: 'hit' | 'patch' | 'trigger';
  role: VoiceRole;
}
export interface Range {
  start: number;
  end: number;
}
export interface Section extends Range {
  name: string;
}
export interface Feature extends Range {
  voice: string;
}
export interface Manifest {
  id: string;
  title: string;
  style: string;
  bpm: number;
  key: string;
  bars: number;
  sections: Section[];
  voices: Sound[];
  features: Feature[];
}
export interface Note {
  id: number;
  voice: string;
  tick: number;
  duration: number;
  pitch: number;
  velocity: number;
  channel: number;
}
export interface Song extends Manifest {
  ppq: number;
  notes: Note[];
  tempos: { tick: number; us: number }[];
  meters: { tick: number; numerator: number; denominator: number }[];
  barTicks: number[];
  warnings: string[];
}
export const presets = ['Simple', 'Hybrid', 'Expressive'] as const;
export type Preset = (typeof presets)[number];
export type Role = 'pad' | 'instrument' | 'phrase' | 'backing' | 'omit';
export type Slice = 'hits' | 'quarter' | 'half' | 'bar';
export interface Settings {
  preset: Preset;
  slice: Slice;
  budget: number;
  simultaneous: number;
  switches: number;
  macros: boolean;
  roles: Record<string, Role>;
}
export interface Override extends Range {
  settings: Partial<Settings>;
  locked?: boolean;
  protect?: string[];
}
export interface Project {
  song: Song;
  settings: Settings;
  overrides: Override[];
  edits: Record<number, Edits>;
}
export interface Edits {
  positions: Record<string, number>;
  locks: Record<string, number>;
  names: Record<string, string>;
}
export interface Action {
  id: number;
  voice: string;
  role: Role;
  tick: number;
  duration: number;
  velocity: number;
  sources: number[];
  reason: string;
  /** Key within the section. One instrument key per pitch. */
  key?: string;
  held: boolean;
  pad?: number;
  finger?: string;
}
export interface Pad {
  key: string;
  voice: string;
  name: string;
  family: Family;
  role: Role;
  note: number;
  finger: string;
  locked: boolean;
  pitch?: number;
}
export interface Cue {
  tick: number;
  type: 'bank' | 'launch' | 'stop' | 'route' | 'macro';
  text: string;
  voice?: string;
  hand?: 'L' | 'R';
  duration?: number;
}
export interface Macro {
  voice: string;
  name: string;
  parameter: string;
  min: number;
  max: number;
  start: number;
  reset: 'reset' | 'hold';
  tick: number;
  endTick: number;
}
export interface Issue {
  tick: number;
  reason: string;
  gapMs?: number;
  from?: number;
  to?: number;
}
export interface Metrics {
  left: number;
  right: number;
  difficult: Issue[];
  conflicts: Issue[];
  relocations: number;
  cost: number;
  active: number;
  anchorRelocations?: number;
}
export interface Placement {
  pads: Pad[];
  metrics: Metrics;
  baseline: Metrics;
  baselinePads: Pad[];
}
export interface Page extends Section, Placement {
  bank: string;
  version: string;
  actions: Action[];
  cues: Cue[];
  macros: Macro[];
  issues: Issue[];
}
export interface Plan {
  project: Project;
  pages: Page[];
  version: string;
}
