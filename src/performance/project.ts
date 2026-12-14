import type { Edits, Override, Page, Preset, Project, Range, Settings, Song } from './types';

export function defaults(preset: Preset): Settings {
  const common = { preset, roles: {}, macros: false };
  switch (preset) {
    case 'Simple':
      return { ...common, slice: 'half', budget: 5, simultaneous: 2, switches: 0 };
    case 'Hybrid':
      return { ...common, slice: 'quarter', budget: 16, simultaneous: 3, switches: 2, macros: true };
    case 'Expressive':
      return { ...common, slice: 'hits', budget: 28, simultaneous: 5, switches: 6, macros: true };
  }
}

export function projectFor(song: Song, preset: Preset = 'Hybrid'): Project {
  return { song, settings: defaults(preset), overrides: [], edits: {} };
}
export function inRange(range: Range, bar: number) {
  return range.start <= bar && bar < range.end;
}
export function settingsAt(project: Project, bar: number) {
  let settings = project.settings;
  const protect = new Set<string>();
  let locked = false;
  for (const change of project.overrides) {
    if (!inRange(change, bar) || locked) continue;
    const next = change.settings;
    const base = next.preset ? defaults(next.preset) : settings;
    settings = { ...base, ...next, roles: { ...base.roles, ...next.roles } };
    change.protect?.forEach((v) => protect.add(v));
    locked = !!change.locked;
  }
  return { settings, protect: [...protect], locked };
}

/** Keep explicit role choices, placement locks and protected hooks when changing difficulty. */
export function setPreset(project: Project, preset: Preset): Project {
  return { ...project, settings: { ...defaults(preset), roles: project.settings.roles } };
}

export function editRange(project: Project, change: Override): Project {
  const { start, end } = change;
  if (start < 0 || start >= end || end > project.song.bars) throw Error('Choose a valid bar range.');
  if (!change.locked) {
    // An edit that spans a lock must not reappear later when that lock is removed.
    const overrides = [...project.overrides];
    let first = start;
    for (let bar = start; bar <= end; bar++) {
      if (bar < end && !settingsAt(project, bar).locked) continue;
      if (bar > first) overrides.push({ ...change, start: first, end: bar });
      first = bar + 1;
    }
    return { ...project, overrides };
  }
  // Snapshot the effective settings, including inherited defaults, at lock time.
  const overrides = [...project.overrides];
  for (let bar = start; bar < end; bar++) {
    const current = settingsAt(project, bar);
    if (!current.locked)
      overrides.push({
        start: bar,
        end: bar + 1,
        settings: current.settings,
        protect: current.protect,
        locked: true,
      });
  }
  return { ...project, overrides };
}

/** Remove one local choice, preserving both sides of a partially covered span. */
export function clearVoice(project: Project, range: Range, voice: string, field: 'protect' | 'role'): Project {
  const overrides = project.overrides.flatMap((o) => {
    if (o.locked || o.end <= range.start || o.start >= range.end) return [o];
    const part = { ...o, start: Math.max(o.start, range.start), end: Math.min(o.end, range.end) };
    if (field === 'protect' && o.protect?.includes(voice)) part.protect = o.protect.filter((v) => v !== voice);
    else if (field === 'role' && o.settings.roles?.[voice]) {
      const roles = { ...o.settings.roles };
      delete roles[voice];
      part.settings = { ...o.settings, roles };
    } else return [o];
    return [
      ...(o.start < range.start ? [{ ...o, end: range.start }] : []),
      part,
      ...(o.end > range.end ? [{ ...o, start: range.end }] : []),
    ];
  });
  return { ...project, overrides };
}

export function clearRange(project: Project, range: Range, unlock = false): Project {
  return {
    ...project,
    overrides: project.overrides.flatMap((o) => {
      if (o.end <= range.start || o.start >= range.end || !!o.locked !== unlock) return [o];
      return [
        ...(o.start < range.start ? [{ ...o, end: range.start }] : []),
        ...(o.end > range.end ? [{ ...o, start: range.end }] : []),
      ];
    }),
  };
}

export function propose(project: Project, range: Range, request: string): Project {
  const text = request.trim().toLowerCase();
  const preset = /simpl|eas|lighter/.test(text)
    ? 'Simple'
    : /express|harder/.test(text)
      ? 'Expressive'
      : /hybrid/.test(text)
        ? 'Hybrid'
        : undefined;
  const roles: Settings['roles'] = {};
  for (const v of project.song.voices) {
    if ([v.role, v.name.toLowerCase(), v.family].some((name) => text.includes(name))) {
      if (/backing|automate/.test(text)) roles[v.id] = 'backing';
      else if (/live|keep/.test(text) && v.role !== 'sub') roles[v.id] = 'pad';
    }
  }
  if (!preset && !Object.keys(roles).length)
    throw Error('Try “simplify”, “hybrid”, “expressive”, “bass live” or “drums on backing”.');
  return editRange(project, {
    start: range.start,
    end: range.end,
    settings: { ...(preset ? { preset } : {}), roles },
  });
}

export function editsFor(project: Project, start: number): Edits {
  return project.edits[start] ?? { positions: {}, locks: {}, names: {} };
}

export function editPad(
  project: Project,
  page: Page,
  key: string,
  edit: { to?: number; name?: string; lock?: boolean },
): Project {
  const pad = page.pads.find((p) => p.key === key);
  if (!pad) throw Error('That pad is no longer active.');
  const old = editsFor(project, page.start);
  const next = { positions: { ...old.positions }, locks: { ...old.locks }, names: { ...old.names } };
  if (edit.name?.trim()) next.names[key] = edit.name.trim().slice(0, 30);
  if (edit.lock) next.locks[key] = pad.note;
  if (edit.lock === false) {
    for (const [k, n] of Object.entries(next.locks)) if (n === pad.note) delete next.locks[k];
  }
  if (edit.to !== undefined) {
    const other = page.pads.find((p) => p.note === edit.to);
    if (pad.locked || other?.locked || Object.values(next.locks).includes(edit.to))
      throw Error('Unlock the pad before moving it.');
    for (const [k, n] of Object.entries(next.positions)) if (n === edit.to) delete next.positions[k];
    if (other) next.positions[other.key] = pad.note;
    next.positions[key] = edit.to;
  }
  return { ...project, edits: { ...project.edits, [page.start]: next } };
}

export function splitSection(project: Project, start: number, bar: number): Project {
  const sections = project.song.sections.flatMap((s) =>
    s.start === start && start < bar && bar < s.end
      ? [
          { ...s, end: bar },
          { ...s, name: s.name + ' II', start: bar },
        ]
      : [s],
  );
  return {
    ...project,
    song: { ...project.song, sections },
    edits: { ...project.edits, [bar]: editsFor(project, start) },
  };
}

export function mergeSection(project: Project, start: number): Project {
  const sections = [...project.song.sections];
  const index = sections.findIndex((s) => s.start === start);
  const next = sections[index + 1];
  if (!next) return project;
  const a = editsFor(project, start),
    b = editsFor(project, next.start);
  const merged = {
    names: { ...b.names, ...a.names },
    positions: { ...b.positions, ...a.positions },
    locks: { ...b.locks, ...a.locks },
  };
  const fixed = Object.values({ ...merged.positions, ...merged.locks });
  if (new Set(fixed).size !== fixed.length || Object.entries(b.locks).some(([k, n]) => merged.locks[k] !== n))
    throw Error('Resolve incompatible pad placements before merging.');
  sections.splice(index, 2, { ...sections[index], end: next.end });
  const edits = { ...project.edits, [start]: merged };
  delete edits[next.start];
  return { ...project, song: { ...project.song, sections }, edits };
}
