/**
 * Arrangement adapter around PushFlow's Natural Pose and Greedy components.
 * We optimize the manual actions only. A held note occupies its finger through
 * release, whereas a long one-shot or a phrase launch leaves its finger free.
 */
import { drumRackNoteAt, DRUM_RACK_BOTTOM_LEFT_NOTE } from '../engine/surface/drumRackPads';
import { buildFingerAssignmentFromLayout } from '../engine/optimization/greedyEvaluation';
import { naturalPoseSeed } from '../engine/optimization/seedGenerators';
import {
  ALTERNATION_DT_THRESHOLD,
  COMFORTABLE_HAND_SPEED,
  FINGER_PREFERENCE_COST,
  MAX_HAND_SPEED,
} from '../engine/prior/biomechanicalModel';
import { resolveNeutralPadPositions } from '../engine/prior/handPose';
import { isStrictGripValid } from '../engine/prior/feasibility';
import { buildPerformanceMoments } from '../engine/structure/momentBuilder';
import { extractSoundFeatures, rankByImportance } from '../engine/structure/soundFeatures';
import { isZoneValid } from '../engine/surface/handZone';
import { adjacentPads, ALL_PADS } from '../engine/surface/padGrid';
import { ALL_FINGERS, type FingerType, type HandSide } from '../types/fingerModel';
import { gridDistance, padKey, type PadCoord } from '../types/padGrid';
import type { FingerCoordinate, InstrumentConfig } from '../types/performance';
import type { Voice } from '../types/voice';
import { fingerLabel } from '../utils/fingerNotation';
import { midiNoteToName } from '../utils/midiNotes';
import { createSeededRng } from '../utils/seededRng';
import { secondsAt } from './timing';
import type { Action, Edits, Metrics, Pad, Page, Placement, Song } from './types';

export const placementDefaults = {
  comfortableSpeed: COMFORTABLE_HAND_SPEED,
  maximumSpeed: MAX_HAND_SPEED,
  alternateMs: ALTERNATION_DT_THRESHOLD * 1000,
  repeatWarningMs: 120,
  releaseWarningMs: 45,
  travel: 1,
  difficult: 4,
  conflict: 10000,
  repeat: 1.5,
  finger: 0.6,
  wrongHand: 2.25,
  alignment: 0.14,
  offCenter: 0.06,
  move: 5,
  changeFinger: 2,
  moveAnchor: 20,
  displacedAnchor: 25,
  anchorFinger: 12,
  passes: 2,
};
const push: InstrumentConfig = {
  id: 'push-3',
  name: 'Push 3',
  rows: 8,
  cols: 8,
  bottomLeftNote: DRUM_RACK_BOTTOM_LEFT_NOTE,
  layoutMode: 'drum_64',
};
const noteAt = ({ row, col }: PadCoord) => drumRackNoteAt(row, col);
const grid = new Map(ALL_PADS.map((p) => [noteAt(p), p]));
const cell = ({ row, col }: PadCoord) => padKey(row, col);
const distance = (x: number, y: number) => Math.sqrt(x * x + y * y);
const round = (x: number) => Math.round(x * 100) / 100;

interface Slot extends PadCoord {
  hand: HandSide;
  finger: FingerType;
  label: string;
  note: number;
  owner: number;
}
function slot(p: PadCoord, hand: HandSide, finger: FingerType): Slot {
  return {
    ...p,
    hand,
    finger,
    label: fingerLabel(hand, finger),
    note: noteAt(p),
    owner: ALL_FINGERS.indexOf(finger) + (hand === 'left' ? 0 : 5),
  };
}
const slots = ALL_PADS.flatMap((p) =>
  (['left', 'right'] as const).flatMap((hand) => ALL_FINGERS.map((f) => slot(p, hand, f))),
);
const priorSlot = (p: Pad) => slots.find((s) => s.note === p.note && s.label === p.finger)!;

type Strike = Action & { key: string };
const strikes = (actions: Action[]) => actions.filter((a): a is Strike => !!a.key).sort((a, b) => a.tick - b.tick);

/** Same action sequence, placement locks, incoming hand state and tempo for both candidates. */
export function place(
  song: Song,
  actions: Action[],
  edits: Edits,
  previous?: Page,
  options: Partial<typeof placementDefaults> = {},
): Placement {
  const cfg = { ...placementDefaults, ...options };
  const live = strikes(actions);
  const keys = [...new Set(live.map((a) => a.key))];
  if (keys.length > ALL_PADS.length) throw new Error('More than 64 live keys in this bank');
  const ids = new Map(keys.map((key, i) => [key, i]));
  const fixed = new Map<number, PadCoord>();
  const direct = new Set(live.filter((a) => a.role === 'pad').map((a) => a.voice));
  const meta = keys.map((key, i) => {
    const first = live.find((a) => a.key === key)!;
    const sound = song.voices.find((s) => s.id === first.voice)!;
    const hand: HandSide = ['drums', 'cymbals'].includes(sound.family) ? 'left' : 'right';
    const pitch = first.role === 'instrument' ? song.notes[first.sources[0]].pitch : undefined;
    const clip = first.role === 'phrase' && direct.has(first.voice);
    const label = clip ? (sound.role === 'snare' ? 'Roll' : sound.name + ' clip') : sound.name;
    const name = edits.names[key] ?? (pitch == null ? label : midiNoteToName(pitch));
    const anchor =
      clip || pitch != null
        ? undefined
        : sound.role === 'kick'
          ? { row: 3, col: 3 }
          : sound.role === 'snare'
            ? { row: 3, col: 2 }
            : undefined;
    const prior = previous?.pads.find((p) => p.key === key);
    const locked = edits.locks[key] != null;
    const note = edits.locks[key] ?? edits.positions[key];
    if (note != null) {
      const pos = grid.get(note);
      if (!pos || [...fixed.values()].includes(pos)) throw new Error('Invalid or duplicated pad assignment');
      fixed.set(i, pos);
    }
    const pad = { key, voice: sound.id, role: first.role, name, family: sound.family, locked, pitch };
    return { pad, hand, anchor, prior };
  });

  // A dense temporary number is only for legacy feature extraction. Original
  // MIDI pitch never drives placement. The identity key survives every step.
  function events(list: Strike[]) {
    return list.map((a, i) => ({
      voiceId: a.key,
      noteNumber: ids.get(a.key) ?? -1,
      eventKey: String(i),
      velocity: a.velocity,
      startTime: secondsAt(song, a.tick),
    }));
  }
  const input = events(live);
  const features = extractSoundFeatures(input);
  const voices = new Map<string, Voice>(
    meta.map(({ pad }) => [
      pad.key,
      {
        id: pad.key,
        name: pad.name,
        originalMidiNote: null,
        color: '',
        sourceFile: song.id,
        sourceType: 'midi_track',
      },
    ]),
  );
  const natural = naturalPoseSeed.generate({
    features,
    voices,
    instrumentConfig: push,
    rng: createSeededRng(0),
    placementLocks: Object.fromEntries([...fixed].map(([i, p]) => [keys[i], cell(p)])),
  });

  // Mirror the engine's seed to the requested family side and resolve
  // collisions by nearest free pad. User-assigned positions take precedence.
  const positions = new Map(fixed);
  for (const [coord, v] of Object.entries(natural.padToVoice)) {
    const i = ids.get(v.id)!;
    if (positions.has(i)) continue;
    const [row, col] = coord.split(',').map(Number);
    const left = meta[i].hand === 'left';
    const target = { row, col: col < 4 === left ? col : 7 - col };
    const used = new Set(positions.values());
    const score = (p: PadCoord) => (p.col < 4 === left ? 0 : 10) + gridDistance(target, p);
    positions.set(i, ALL_PADS.filter((p) => !used.has(p)).sort((a, b) => score(a) - score(b))[0]);
  }

  // Compile one timeline for all candidate scores, including the incoming
  // section's finger release times, grips and last strike centroid per hand.
  const incoming = previous?.pads.map(priorSlot) ?? [];
  const previousKeys = previous?.pads.map((p) => p.key) ?? [];
  const chords = new Map<string, { indices: number[]; ticks: number[] }>();
  let holds: { index: number; end: number }[] = [];
  function moments(list: Strike[], prior: boolean) {
    return buildPerformanceMoments(prior ? events(list) : input).map((m) => {
      const hits = m.notes.map((n) => {
        const a = list[Number(n.noteKey)];
        const index = prior ? keys.length + previousKeys.indexOf(a.key) : ids.get(a.key)!;
        const time = n.startTime! * 1000;
        const release = a.held ? secondsAt(song, a.tick + a.duration) * 1000 : time;
        return { index, time, release, tick: a.tick, end: a.tick + a.duration, held: a.held };
      });
      const tick = hits[0].tick;
      holds = holds.filter((h) => h.end > tick);
      const indices = [...holds, ...hits].map((h) => h.index).sort((a, b) => a - b);
      if (!prior && indices.length > 1) {
        const key = indices.join(',');
        if (!chords.has(key)) chords.set(key, { indices, ticks: [] });
        chords.get(key)!.ticks.push(tick);
      }
      holds.push(...hits.filter((h) => h.held));
      return { tick, time: m.startTime * 1000, hits };
    });
  }
  const before = moments(strikes(previous?.actions ?? []), true);
  const timeline = moments(live, false);
  // PushFlow's solver sees chords extended by notes that still need holding.
  const grips = [...chords.values()].map(({ indices }) => ({
    notes: indices.filter((i) => i < keys.length).map((i) => ({ voiceId: keys[i] })),
  }));
  function assign(coords: PadCoord[], preferAnchors = false) {
    const padToVoice = Object.fromEntries(coords.map((p, i) => [cell(p), voices.get(keys[i])!]));
    const preferred: Record<string, { hand: HandSide; finger: FingerType }> = {};
    if (preferAnchors)
      meta.forEach(({ anchor, pad }, i) => {
        if (anchor && cell(coords[i]) === cell(anchor)) {
          preferred[pad.key] = { hand: 'left', finger: anchor.col === 3 ? 'index' : 'middle' };
        }
      });
    const owners = buildFingerAssignmentFromLayout({ ...natural, padToVoice }, grips, preferred);
    return coords.map((p) => {
      const { hand, finger } = owners[cell(p)];
      return slot(p, hand, finger);
    });
  }

  // Only the last centroid per hand and last release per finger need to
  // cross the boundary. Compute these once, outside the local search.
  const last = () => ({ x: 0, y: 0, time: -Infinity, note: 0 });
  const initial = { left: last(), right: last() };
  type Contact = { time: number; release: number; pad: Slot };
  const priorContacts: Contact[] = [];
  const priorReleases = new Map<number, number>();
  for (const m of before) {
    for (const hand of ['left', 'right'] as const) {
      const hits = m.hits.filter((h) => incoming[h.index - keys.length].hand === hand);
      if (!hits.length) continue;
      let x = 0,
        y = 0,
        note = 0;
      for (const hit of hits) {
        const pad = incoming[hit.index - keys.length];
        priorContacts[pad.owner] = { pad, time: hit.time, release: hit.release };
        if (hit.held) priorReleases.set(pad.note, hit.release);
        x += pad.col;
        y += pad.row;
        note = pad.note;
      }
      initial[hand] = { x: x / hits.length, y: y / hits.length, note, time: m.time };
    }
  }

  function score(candidate: Slot[], report = false) {
    const metrics: Metrics = {
      cost: 0,
      left: 0,
      right: 0,
      relocations: 0,
      anchorRelocations: 0,
      active: keys.length,
      difficult: [],
      conflicts: [],
    };
    const slots = [...candidate, ...incoming];
    let cost = 0,
      conflicts = 0;
    function conflict(ticks: number[], reason: string) {
      conflicts += ticks.length;
      if (report) for (const tick of ticks) metrics.conflicts.push({ tick, reason });
    }
    for (const [i, p] of candidate.entries()) {
      const { pad, prior, hand, anchor } = meta[i];
      if (!isZoneValid(p, p.hand)) conflict([live.find((a) => a.key === pad.key)!.tick], 'Out of hand zone');
      if (prior && prior.note !== p.note) {
        metrics.relocations++;
        if (anchor) {
          metrics.anchorRelocations!++;
          cost += cfg.moveAnchor;
        }
        cost += cfg.move;
      }
      if (prior && p.label !== prior.finger) cost += cfg.changeFinger;
      if (anchor) {
        const emphasis = 1 + features.get(pad.key)!.frequency / 16;
        if (p.note !== noteAt(anchor)) cost += cfg.displacedAnchor * emphasis;
        if (p.label !== (anchor.col === 3 ? 'L2' : 'L3')) cost += cfg.anchorFinger * emphasis;
      }
      const idealCol = p.hand === 'left' ? 4 - p.owner : p.owner - 2;
      cost +=
        features.get(pad.key)!.frequency *
        ((p.hand === hand ? 0 : cfg.wrongHand) +
          cfg.finger * FINGER_PREFERENCE_COST[p.finger] +
          cfg.alignment * Math.abs(p.col - idealCol) +
          cfg.offCenter * Math.abs(p.row - 3));
    }

    for (const { indices, ticks } of chords.values()) {
      const hands: Record<HandSide, Partial<Record<FingerType, FingerCoordinate>>> = { left: {}, right: {} };
      let reason = '',
        maxL = -1,
        minR = 8;
      for (const i of indices) {
        const p = slots[i];
        if (hands[p.hand][p.finger]) reason = p.label + ' already in use';
        hands[p.hand][p.finger] = { x: p.col, y: p.row };
        if (p.hand === 'left') maxL = Math.max(p.col, maxL);
        else minR = Math.min(p.col, minR);
      }
      if (reason) conflict(ticks, reason);
      else if (maxL >= minR) conflict(ticks, 'Crossed or overlapping hands');
      else if (
        (maxL >= 0 && !isStrictGripValid(hands.left, 'left')) ||
        (minR < 8 && !isStrictGripValid(hands.right, 'right'))
      )
        conflict(ticks, 'Outside strict finger reach or ordering');
    }

    const lastFinger = priorContacts.slice();
    const hands = { left: { ...initial.left }, right: { ...initial.right } };
    function transition(
      speed: number,
      repeated: boolean,
      tick: number,
      gap: number,
      from: number,
      to: number,
      reason: string,
    ) {
      const impossible = speed > cfg.maximumSpeed;
      if (!impossible && !repeated && speed <= cfg.comfortableSpeed) return;
      if (impossible) conflicts++;
      else cost += cfg.difficult;
      if (report)
        (impossible ? metrics.conflicts : metrics.difficult).push({ tick, gapMs: round(gap), from, to, reason });
    }
    for (const m of timeline) {
      for (const h of ['left', 'right'] as const) {
        let x = 0,
          y = 0,
          n = 0,
          note = 0;
        for (const hit of m.hits) {
          const p = slots[hit.index];
          if (p.hand !== h) continue;
          x += p.col;
          y += p.row;
          n++;
          note = p.note;
          const last = lastFinger[p.owner];
          const priorRelease = priorReleases.get(p.note);
          if (
            priorRelease != null &&
            hit.time >= priorRelease &&
            hit.time - priorRelease < cfg.releaseWarningMs &&
            last?.pad.note !== p.note
          ) {
            transition(
              0,
              true,
              hit.tick,
              hit.time - priorRelease,
              p.note,
              p.note,
              'Quick retrigger after bank change',
            );
          }
          if (last && hit.time >= last.release) {
            const gap = hit.time - last.release;
            const dt = hit.time - last.time;
            const speed = (gridDistance(last.pad, p) * 1000) / Math.max(0.001, gap);
            cost += cfg.repeat * Math.max(0, 1 - dt / cfg.alternateMs);
            const rushed = dt < cfg.repeatWarningMs || gap < cfg.releaseWarningMs;
            transition(
              speed,
              rushed,
              hit.tick,
              gap,
              last.pad.note,
              p.note,
              p.label + (rushed ? ' quick retrigger' : ' fast finger move'),
            );
          }
          lastFinger[p.owner] = { release: hit.release, time: hit.time, pad: p };
        }
        if (!n) continue;
        x /= n;
        y /= n;
        const last = hands[h];
        if (Number.isFinite(last.time)) {
          const travel = distance(x - last.x, y - last.y);
          const gap = m.time - last.time;
          metrics[h] += travel;
          transition((travel * 1000) / gap, false, m.tick, gap, last.note, note, h + ' hand travel');
        }
        last.x = x;
        last.y = y;
        last.time = m.time;
        last.note = note;
      }
    }
    metrics.cost = round(cost + cfg.conflict * conflicts + cfg.travel * (metrics.left + metrics.right));
    metrics.left = round(metrics.left);
    metrics.right = round(metrics.right);
    return { metrics, conflicts };
  }

  // Compare the seed with a continuity candidate, then improve locally.
  // Feasibility always comes first irrespective of user-provided weights.
  const baseline = assign(keys.map((_, i) => positions.get(i)!));
  let best = baseline,
    result = score(best);
  function consider(candidate: Slot[]) {
    const next = score(candidate);
    if (
      next.conflicts < result.conflicts ||
      (next.conflicts === result.conflicts && next.metrics.cost < result.metrics.cost)
    ) {
      best = candidate;
      result = next;
    }
  }
  const stable: PadCoord[] = [...baseline];
  for (const anchorFirst of [false, true]) {
    meta.forEach(({ anchor, prior }, i) => {
      if (fixed.has(i)) return;
      const target = anchorFirst ? anchor : prior && grid.get(prior.note);
      if (!target) return;
      const j = stable.findIndex((p) => noteAt(p) === noteAt(target));
      if (fixed.has(j) || (anchorFirst && j >= 0 && meta[j].anchor)) return;
      if (j >= 0) stable[j] = stable[i];
      stable[i] = target;
    });
  }
  consider(assign(stable));
  consider(assign(stable, true));

  // The mirrored seed can stack all high-frequency percussion in a single
  // column. Try the same importance order in compact rows under both hands.
  const compact = new Map(fixed);
  const ranked = rankByImportance(features).map((f) => ids.get(f.voiceId)!);
  const ordered = ranked.sort((a, b) => Number(!!meta[b].anchor) - Number(!!meta[a].anchor));
  for (const i of ordered) {
    if (compact.has(i)) continue;
    const { hand, anchor } = meta[i];
    const target = anchor ?? { row: 3, col: hand === 'left' ? 3 : 4 };
    const used = new Set(compact.values());
    const rank = (p: PadCoord) =>
      (p.col < 4 === (hand === 'left') ? 0 : 10) +
      Math.abs(p.row - target.row) * 2.25 +
      Math.abs(p.col - target.col);
    compact.set(i, ALL_PADS.filter((p) => !used.has(p)).sort((a, b) => rank(a) - rank(b))[0]);
  }
  consider(
    assign(
      keys.map((_, i) => compact.get(i)!),
      true,
    ),
  );
  const neutral = resolveNeutralPadPositions(natural, push);
  for (let pass = 0; pass < cfg.passes; pass++) {
    const start = best;
    for (let i = 0; i < keys.length; i++) {
      if (!fixed.has(i)) {
        // Move and re-finger together when an isolated move would require
        // a bad intermediate grip. Include each finger's Pose 0 resting pad.
        for (const f of ALL_FINGERS) {
          const h = meta[i].hand;
          const dest = neutral[fingerLabel(h, f)];
          const j = best.findIndex((p) => p.note === noteAt(dest));
          if (fixed.has(j) || j === i) continue;
          const next = [...best];
          if (j >= 0) next[j] = next[i];
          next[i] = slot(dest, h, f);
          consider(next);
        }
        const base = best;
        for (const dest of adjacentPads(base[i])) {
          const j = base.findIndex((p) => p.note === noteAt(dest));
          if (fixed.has(j)) continue;
          const candidate = [...base];
          if (j >= 0) [candidate[i], candidate[j]] = [candidate[j], candidate[i]];
          else candidate[i] = slot(dest, base[i].hand, base[i].finger);
          if (isZoneValid(candidate[i], candidate[i].hand)) consider(candidate);
        }
      }
      const here = best[i];
      for (const h of ['left', 'right'] as const) {
        if (!isZoneValid(here, h)) continue;
        for (const f of ALL_FINGERS) {
          const candidate = [...best];
          candidate[i] = slot(here, h, f);
          consider(candidate);
        }
      }
    }
    if (start === best) break;
  }

  const pads = (solution: Slot[]): Pad[] =>
    solution.map(({ note, label }, i) => ({ ...meta[i].pad, note, finger: label }));
  for (const a of live) {
    const p = best[ids.get(a.key)!];
    a.pad = p.note;
    a.finger = p.label;
  }
  return {
    pads: pads(best),
    metrics: score(best, true).metrics,
    baselinePads: pads(baseline),
    baseline: score(baseline, true).metrics,
  };
}
