import { MOMENT_EPSILON } from '../types/performanceEvent';
import { place } from './placement';
import { editsFor, inRange, settingsAt } from './project';
import { barAt, secondsAt } from './timing';
import type {
  Action,
  Cue,
  Issue,
  Macro,
  Note,
  Page,
  Plan,
  Project,
  Role,
  Section,
  Settings,
  Sound,
} from './types';

function digest(value: unknown) {
  const str = JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) hash = Math.imul(hash ^ str.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function defaultRole(v: Sound, s: Settings, bar: number): Role {
  const slice = s.slice === 'hits' ? 'pad' : 'phrase';
  if (v.family === 'drums') {
    if (v.role === 'percussion' || s.preset === 'Simple') return slice;
    return 'pad';
  }
  if (s.preset === 'Simple' || v.role === 'sub' || v.role === 'chord') return 'backing';
  if (v.role === 'hat') return slice;
  if (v.role === 'lead' && s.preset === 'Hybrid') return bar % 4 === 3 ? slice : 'backing';
  if (v.role === 'fx' && s.preset === 'Hybrid') return 'backing';
  return 'pad';
}

function individual(n: Note, role: Role, sound: Sound, reason: string): Action {
  const key =
    role === 'instrument'
      ? 'instrument/' + n.voice + '/' + n.pitch
      : role === 'pad'
        ? 'pad/' + n.voice
        : undefined;
  return {
    id: n.id,
    voice: n.voice,
    tick: n.tick,
    duration: n.duration,
    velocity: n.velocity,
    sources: [n.id],
    role,
    reason,
    key,
    held: role === 'instrument' || (role === 'pad' && sound.kind === 'patch'),
  };
}

function phrases(notes: Note[], s: Settings, start: number, end: number, ppq: number): Action[] {
  // A phrase is always one voice. Leading space and tails live in the source
  // offsets, independent of the MIDI gate that starts this occurrence.
  const span = s.slice === 'half' ? ppq * 2 : s.slice === 'quarter' ? ppq : end - start;
  const clips = new Map<number, Action>();
  for (const n of notes) {
    const tick = start + Math.floor((n.tick - start) / span) * span;
    if (!clips.has(tick))
      clips.set(tick, {
        tick,
        id: n.id,
        voice: n.voice,
        duration: Math.min(span, end - tick),
        velocity: n.velocity,
        role: 'phrase',
        key: 'phrase/' + n.voice,
        held: false,
        sources: [],
        reason: 'One trigger replays this voice with its original timing and releases.',
      });
    clips.get(tick)!.sources.push(n.id);
  }
  return [...clips.values()];
}

function sequence(project: Project, section: Section, bank: string, notes: Note[], previous?: Page) {
  const { song } = project;
  const ticks = song.barTicks;
  const next = song.sections.find((p) => p.start === section.end);
  const holdLimit = ticks[next?.end ?? song.bars];
  const actions: Action[] = [],
    issues: Issue[] = [],
    cues: Cue[] = [],
    macros: Macro[] = [];
  const edits = editsFor(project, section.start);
  const byBar = new Map<number, Note[]>();
  for (const n of notes) {
    const b = barAt(song, n.tick);
    if (!byBar.has(b)) byBar.set(b, []);
    byBar.get(b)!.push(n);
  }
  let route: string | undefined;
  let switches = 0;
  let held = previous?.actions.filter((a) => a.held && a.tick + a.duration > ticks[section.start]) ?? [];
  const used = new Set<string>();
  const backing = new Set<string>();
  const bankBudget = Math.max(
    ...Array.from(
      { length: section.end - section.start },
      (_, i) => settingsAt(project, section.start + i).settings.budget,
    ),
  );
  cues.push({
    type: 'bank',
    tick: ticks[section.start],
    text: 'Auto-select ' + bank + ' · main rack · preserve tails',
  });
  function switchRoute(voice: string | undefined, tick: number) {
    if (route === voice) return;
    const name = song.voices.find((v) => v.id === voice)?.name;
    cues.push({
      type: 'route',
      tick,
      voice,
      text: name ? 'Arm ' + name + ' · drums to backing' : 'Return to pads · release keys · reset filter',
    });
    route = voice;
    switches++;
  }
  for (let bar = section.start; bar < section.end; bar++) {
    const { settings: s, protect, locked } = settingsAt(project, bar);
    const tick = ticks[bar],
      end = ticks[bar + 1];
    const candidates: { action: Action; priority: number; fixed: boolean }[] = [];
    const feature = song.features.find(
      (f) => inRange(f, bar) && !s.roles[f.voice] && !protect.some((voice) => voice !== f.voice),
    );
    const manual = song.voices.filter((v) => s.roles[v.id] === 'instrument');
    let instrument: string | undefined = manual[0]?.id ?? feature?.voice;
    if (manual.length > 1) issues.push({ tick, reason: 'Only one instrument can receive the live route.' });
    if (instrument && instrument !== route && switches + 2 > s.switches) {
      if (manual.length) issues.push({ tick, reason: 'Raise the switch limit for the requested instrument.' });
      instrument = undefined;
    }
    switchRoute(instrument, tick);
    if (instrument && s.macros) {
      const last = macros[macros.length - 1];
      if (last && last.voice === instrument && last.endTick === tick) last.endTick = end;
      else
        macros.push({
          voice: instrument,
          tick,
          endTick: end,
          name: 'Brightness',
          parameter: 'Low-pass cutoff (Hz)',
          min: 200,
          max: 8000,
          start: 2400,
          reset: 'reset',
        });
    }
    const active = new Set<string>();
    const barNotes = byBar.get(bar) ?? [];
    const backingNow = new Set<string>();
    for (const v of song.voices) {
      const source = barNotes.filter((n) => n.voice === v.id);
      const protectedVoice = protect.includes(v.id);
      const choice = s.roles[v.id];
      let role = choice ?? defaultRole(v, s, bar - section.start);
      let reason = choice
        ? 'Performer choice'
        : role === 'backing'
          ? 'Leave space for the groove'
          : v.family === 'drums'
            ? 'Keep the groove under the left hand'
            : 'Play the accent independently';
      if (protectedVoice) {
        role = 'pad';
        reason = 'Protected hook';
      }
      if (instrument && role !== 'omit') {
        if (v.id === instrument) {
          role = 'instrument';
          reason = 'Featured instrument';
        } else {
          if ((protectedVoice || (choice && choice !== 'backing')) && source.length)
            issues.push({ tick, reason: v.name + ' needs a separate live route during the riff.' });
          role = 'backing';
          reason = 'Hands free for the instrument';
        }
      } else if (role === 'instrument') role = 'backing';
      if (role === 'backing') backingNow.add(v.id);
      if (!source.length) continue;
      // Dense snare rolls use a separate manual clip in Hybrid. The
      // regular backbeat stays an independent hit in ungrouped bars.
      if (
        role === 'pad' &&
        !choice &&
        !protectedVoice &&
        s.preset === 'Hybrid' &&
        s.slice !== 'hits' &&
        v.role === 'snare' &&
        source.some((n, i) => i > 0 && secondsAt(song, n.tick) - secondsAt(song, source[i - 1].tick) < 0.12)
      )
        role = 'phrase';
      const group =
        role === 'phrase'
          ? phrases(source, s, tick, end, song.ppq)
          : source.map((n) => individual(n, role, v, reason));
      for (const action of group) {
        const fixed =
          protectedVoice ||
          locked ||
          !!choice ||
          role === 'instrument' ||
          !!(action.key && edits.locks[action.key]);
        const priority = fixed
          ? 0
          : ['kick', 'snare'].includes(v.role)
            ? 1
            : ['bass', 'chop'].includes(v.role)
              ? 2
              : v.role === 'lead'
                ? 3
                : 4;
        candidates.push({ action, priority, fixed });
      }
    }

    const accepted: Action[] = [];
    // Allocate anchors and explicit choices first, including reservations for
    // sustained notes. A reduced part always goes to backing with an explanation.
    for (const { action: a, fixed } of candidates.sort(
      (a, b) => a.priority - b.priority || a.action.tick - b.action.tick,
    )) {
      if (!a.key) {
        actions.push(a);
        continue;
      }
      const until = a.tick + (a.held ? a.duration : 1);
      const overlaps = [...held, ...accepted].filter(
        (b) => b.tick < until && b.tick + (b.held ? b.duration : 1) > a.tick,
      );
      const near = accepted.filter(
        (b) => Math.abs(secondsAt(song, b.tick) - secondsAt(song, a.tick)) <= MOMENT_EPSILON,
      );
      const maxLoad =
        near.length >= s.simultaneous ||
        overlaps.some(
          (b) =>
            overlaps.filter(
              (other) => other.tick <= b.tick && other.tick + (other.held ? other.duration : 1) > b.tick,
            ).length >= s.simultaneous,
        );
      const exceeds =
        until > holdLimit
          ? 'Sustain crosses two bank changes'
          : !used.has(a.key) && used.size >= 64
            ? 'Section capacity'
            : (!active.has(a.key) && active.size >= s.budget) || (!used.has(a.key) && used.size >= bankBudget)
              ? 'Pad budget'
              : [...overlaps, ...near].some((b) => b.key === a.key)
                ? 'Independent retrigger overlaps a hold'
                : maxLoad
                  ? 'Simultaneous demand'
                  : '';
      if (exceeds) {
        if (fixed) issues.push({ tick: a.tick, reason: exceeds + ' · review ' + a.voice });
        for (const id of a.sources)
          actions.push(
            individual(
              song.notes[id],
              'backing',
              song.voices.find((v) => v.id === a.voice)!,
              exceeds + ' → backing',
            ),
          );
        backingNow.add(a.voice);
      } else {
        active.add(a.key);
        used.add(a.key);
        accepted.push(a);
        actions.push(a);
      }
    }
    held = [...held, ...accepted].filter((a) => a.held && a.tick + a.duration > end);
    for (const v of song.voices) {
      if (backingNow.has(v.id) === backing.has(v.id)) continue;
      if (backingNow.has(v.id)) {
        cues.push({ tick, type: 'launch', voice: v.id, text: 'Start backing · ' + v.name });
        backing.add(v.id);
      } else {
        cues.push({ tick, type: 'stop', voice: v.id, text: 'End backing · ' + v.name + ' · let tails ring' });
        backing.delete(v.id);
      }
    }
  }
  switchRoute(undefined, ticks[section.end]);
  for (const voice of backing)
    cues.push({
      tick: ticks[section.end],
      type: 'stop',
      voice,
      text: 'End backing · ' + voice + ' · preserve tails',
    });
  actions.sort((a, b) => a.tick - b.tick || a.id - b.id);
  return { actions, issues, cues, macros };
}

/** A cache entry is valid only with the same incoming placements and crossing holds. */
const signatures = new WeakMap<Page, string>();
export function arrange(project: Project, prior?: Plan): Plan {
  const { song } = project;
  const pages: Page[] = [];
  for (const [i, section] of song.sections.entries()) {
    const bank = 'B' + String(i + 1).padStart(2, '0');
    const from = song.barTicks[section.start],
      until = song.barTicks[section.end];
    const notes = song.notes.filter((n) => n.tick >= from && n.tick < until);
    const edits = editsFor(project, section.start);
    const previous = pages[i - 1];
    const priorPage = prior?.pages[i];
    const signature = digest([
      section,
      bank,
      song.voices,
      song.ppq,
      song.tempos,
      song.barTicks,
      notes,
      song.features.filter((f) => f.start < section.end && f.end > section.start),
      Array.from({ length: section.end - section.start }, (_, b) => settingsAt(project, b + section.start)),
      edits,
      previous?.pads,
      previous?.actions.filter((a) => a.key).map((a) => [a.tick, a.duration, a.held, a.pad, a.finger]),
    ]);
    const nextEnd = song.sections[i + 1]?.end;
    if (priorPage && signatures.get(priorPage) === signature && prior?.pages[i + 1]?.end === nextEnd) {
      pages.push(priorPage);
      continue;
    }
    const seq = sequence(project, section, bank, notes, previous);
    // A single voice changing from hits to a clip keeps its locked physical
    // anchor. When both roles are present they need distinct destinations.
    const active = new Set(seq.actions.map((a) => a.key));
    const locks = { ...edits.locks };
    for (const [key, note] of Object.entries(edits.locks)) {
      if (active.has(key) || key.startsWith('instrument/')) continue;
      const target = (key.startsWith('pad/') ? 'phrase/' : 'pad/') + key.split('/')[1];
      if (active.has(target) && locks[target] == null) locks[target] = note;
    }
    const placed = place(song, seq.actions, { ...edits, locks }, previous);
    // The track change is automated. Only suggest a physical sweep if the
    // left hand has a rest including a 150 ms margin before and after it.
    for (const m of seq.macros) {
      const duration = Math.floor(song.ppq / 2);
      for (let tick = m.tick + song.ppq; tick + duration < m.endTick; tick += song.ppq) {
        const busy = [...(previous?.actions ?? []), ...seq.actions].some(
          (a) =>
            a.finger?.startsWith('L') &&
            secondsAt(song, a.tick) < secondsAt(song, tick + duration) + 0.15 &&
            secondsAt(song, a.tick + (a.held ? a.duration : 0)) > secondsAt(song, tick) - 0.15,
        );
        if (!busy) {
          seq.cues.push({
            tick,
            duration,
            voice: m.voice,
            type: 'macro',
            hand: 'L',
            text: 'L · optional brightness sweep · reset on return',
          });
          break;
        }
      }
    }
    seq.cues.sort((a, b) => a.tick - b.tick);
    const page = { ...section, bank, ...seq, ...placed, version: digest([signature, placed.pads, seq]) };
    signatures.set(page, signature);
    pages.push(page);
  }
  const version = 'PF-' + digest([project, pages.map((p) => p.version)]);
  return { project, pages, version };
}
