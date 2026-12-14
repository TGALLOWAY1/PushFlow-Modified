import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
  Grid3X3,
  SlidersHorizontal,
  Music2,
  Activity,
  Hand,
  Timer,
  ArrowRight,
  Keyboard,
} from 'lucide-react';
import { colors, padNotes } from '../../performance/guide';
import { barAt } from '../../performance/timing';
import { editPad } from '../../performance/project';
import { midiNoteToName } from '../../utils/midiNotes';
import type { Action, Page, Plan, Range } from '../../performance/types';
import { practiceKeys } from './practiceKeys';
import { PracticeTrack } from './PracticeTrack';
import type { Change } from './Studio';
import type { usePlayback } from './usePlayback';

interface Props {
  plan: Plan;
  page: Page;
  bar: number;
  tick: number;
  practice: boolean;
  canPlay: boolean;
  change: Change;
  inspect: (tick: number) => void;
  practiceRange: (r: Range) => void;
  audio: ReturnType<typeof usePlayback>;
  keyboard: boolean;
  toggleKeyboard: () => void;
}
const byTick = (a: Action, tick: number) => a.tick <= tick && tick < a.tick + a.duration;
const roleLabel = {
  instrument: 'Instrument',
  phrase: 'Phrase',
  pad: 'Live pad',
  backing: 'Backing',
  omit: 'Omitted',
};

export function Workspace({
  plan,
  page,
  bar,
  tick,
  practice,
  canPlay,
  change,
  inspect,
  practiceRange,
  keyboard,
  toggleKeyboard,
  audio,
}: Props) {
  const { project } = plan;
  const { song } = project;
  const { barTicks: ticks, voices } = song;
  const [selection, setSelection] = useState<{ key?: string; id?: number }>({});
  const [editing, setEditing] = useState(false);
  const drag = useRef('');
  const pressed = useRef(new Map<number, Action>());
  const [showMidi, setShowMidi] = useState(false);
  const [played, setPlayed] = useState<number[]>([]);
  const [zoom, setZoom] = useState(2);
  useEffect(() => {
    const actions = pressed.current;
    return () => {
      actions.forEach(audio.release);
      actions.clear();
    };
  }, []);
  const live = page.actions.filter((a) => a.key);
  const next = live.filter((a) => a.tick >= tick);
  const selected =
    page.actions.find((a) => a.id === selection.id) ??
    live.find((a) => a.key === selection.key) ??
    next[0] ??
    live[0];
  const pad = page.pads.find((p) => p.key === selected?.key);
  const route = page.cues.filter((c) => c.type === 'route' && c.tick <= tick).pop()?.voice;
  const shortcuts = useMemo(
    () => (practice && keyboard ? practiceKeys(page.pads, route) : new Map<number, string>()),
    [page, practice, route, keyboard],
  );
  const instrument = voices.find((v) => v.id === route);
  const macro = page.macros.find((m) => m.tick <= tick && tick < m.endTick);
  const feature =
    page.cues.filter((c) => c.type === 'route' && c.voice && c.tick <= tick).pop() ??
    page.cues.find((c) => c.type === 'route' && c.voice);
  const featureEnd = page.cues.find((c) => c.type === 'route' && feature && c.tick > feature.tick);
  const current = live.filter((a) =>
    a.held ? byTick(a, tick) : a.tick <= tick && tick - a.tick < song.ppq / 4,
  );
  const start = page.start + Math.floor((bar - page.start) / zoom) * zoom;
  const end = Math.min(start + zoom, page.end);
  const visible = page.actions.filter((a) => a.tick >= ticks[start] && a.tick < ticks[end]);
  const width = ticks[end] - ticks[start];
  const pct = (t: number) => (100 * (t - ticks[start])) / width + '%';
  const lanes = voices
    .map((v) => ({ v, hits: visible.filter((a) => a.voice === v.id) }))
    .filter((l) => l.hits.length)
    .sort((a, b) => Number(b.hits.some((n) => n.key)) - Number(a.hits.some((n) => n.key)));
  const { baseline, metrics } = page;
  const issues = [...page.issues, ...metrics.conflicts, ...metrics.difficult];
  const upcoming = plan.pages
    .flatMap((p) => p.cues)
    .filter((c) => ['route', 'bank', 'macro'].includes(c.type) && c.tick > tick);
  const shifted = metrics.left + metrics.right - baseline.left - baseline.right;
  const source = selected && song.notes[selected.sources[0]];
  function select(action: Action) {
    inspect(action.tick);
    setEditing(false);
    setSelection({ key: action.key, id: action.id });
  }
  function press(note: number, pointer: number) {
    if (!practice || !canPlay || audio.remaining || (audio.playing && audio.mode !== 'practice')) return;
    const choices = live.filter(
      (a) => a.pad === note && (route ? a.role === 'instrument' && a.voice === route : a.role !== 'instrument'),
    );
    if (audio.playing && !choices.some((a) => Math.abs(a.tick - tick) < song.ppq)) return;
    const action = choices.sort((a, b) => Math.abs(a.tick - tick) - Math.abs(b.tick - tick))[0];
    if (!action) return;
    pressed.current.set(pointer, action);
    setPlayed([...pressed.current.values()].map((a) => a.pad!));
    audio.trigger(action);
  }
  function up(pointer: number) {
    const action = pressed.current.get(pointer);
    if (action) audio.release(action);
    if (pressed.current.delete(pointer)) setPlayed([...pressed.current.values()].map((a) => a.pad!));
  }

  // Keep keyboard listeners stable while the playback clock advances.
  const input = useRef({ press, up });
  useLayoutEffect(() => {
    input.current = { press, up };
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, dialog, [contenteditable]'))
        return;
      for (const [note, key] of shortcuts) {
        if (e.key.toUpperCase() === key) {
          e.preventDefault();
          input.current.press(note, -1000 - note);
          break;
        }
      }
    };
    const upKey = (e: KeyboardEvent) => {
      for (const [note, key] of shortcuts) if (e.key.toUpperCase() === key) input.current.up(-1000 - note);
    };
    const release = () => {
      for (const id of pressed.current.keys()) input.current.up(id);
    };
    window.addEventListener('blur', release);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', upKey);
    return () => {
      release();
      window.removeEventListener('blur', release);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', upKey);
    };
  }, [shortcuts, canPlay, audio.playing, audio.mode]);
  return (
    <div className={practice ? 'pf-work pf-practice' : 'pf-work'}>
      <section className="pf-panel pf-rack">
        <div className="pf-row pf-between">
          <h2 className="pf-row">
            {instrument ? <Music2 size={17} /> : <Grid3X3 size={17} />}
            {instrument?.name ?? 'Main rack'} <span>/ {page.name}</span>
          </h2>
          {practice ? (
            <button
              className="pf-btn"
              aria-pressed={keyboard}
              onClick={toggleKeyboard}
              title="Play with the letter keys shown on the pads"
            >
              <Keyboard size={16} />
              Keyboard
            </button>
          ) : (
            <span className="pf-muted">
              {page.pads.length} pads · {page.bank}
            </span>
          )}
        </div>
        <div className="pf-grid" aria-label="Push 3 layout">
          {padNotes.map((note) => {
            const p = page.pads.find((p) => p.note === note);
            const lit =
              audio.playing && canPlay && !audio.remaining
                ? current.some((a) => a.pad === note)
                : selection.id !== undefined &&
                  page.actions.some((a) => a.tick === selected?.tick && a.pad === note);
            const inactive =
              p && practice && (route ? p.role !== 'instrument' || p.voice !== route : p.role === 'instrument');
            return (
              <button
                key={note}
                data-note={note}
                data-key={p?.key}
                title={
                  p
                    ? `${p.name} · ${roleLabel[p.role]} · ${note} ${midiNoteToName(note)} · ${p.finger} · ${p.voice}`
                    : 'Available · ' + note
                }
                className={[
                  'pf-pad',
                  lit ? 'is-lit' : '',
                  played.includes(note) ? 'is-played' : '',
                  inactive ? 'is-inactive' : '',
                  p && pad?.note === note && !practice ? 'is-selected' : '',
                ].join(' ')}
                style={{ backgroundColor: p ? colors[p.family] : colors.empty }}
                aria-keyshortcuts={shortcuts.get(note)}
                aria-label={p ? p.name + ' ' + p.finger + ' MIDI ' + note : 'Empty pad ' + note}
                draggable={!!p && !p.locked && !practice}
                onDragStart={(e) => {
                  if (!p) return;
                  drag.current = p.key;
                  e.dataTransfer.setData('text/plain', p.key);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDragEnd={() => {
                  drag.current = '';
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!practice && drag.current)
                    change(() => editPad(project, page, drag.current, { to: note }));
                }}
                onPointerDown={(e) => {
                  if (practice) {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    press(note, e.pointerId);
                  }
                }}
                onLostPointerCapture={(e) => up(e.pointerId)}
                onPointerUp={(e) => up(e.pointerId)}
                onPointerCancel={(e) => up(e.pointerId)}
                onKeyDown={(e) => {
                  if (!e.repeat && [' ', 'Enter'].includes(e.key)) press(note, -note);
                }}
                onKeyUp={() => up(-note)}
                onClick={() => {
                  setSelection({ key: p?.key });
                  setEditing(false);
                  if (p && !practice && !audio.playing && !visible.some((a) => a.key === p.key)) {
                    const first = live.find((a) => a.key === p.key);
                    if (first) inspect(first.tick);
                  }
                }}
                onDoubleClick={() => {
                  if (p && !practice) setEditing(true);
                }}
              >
                {p && (
                  <>
                    <span>
                      {p.finger}
                      {p.locked && <Lock size={10} />}
                      <small>{note}</small>
                    </span>
                    <b>{p.name}</b>
                    {shortcuts.has(note) ? (
                      <kbd>{shortcuts.get(note)}</kbd>
                    ) : (
                      p.role !== 'pad' && <em>{p.role === 'phrase' ? 'Clip' : 'Key'}</em>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="pf-row pf-legend">
          {(['drums', 'cymbals', 'bass', 'melodic', 'fx', 'backing'] as const).map((k) => (
            <span key={k}>
              <i style={{ background: colors[k] }} />
              {k}
            </span>
          ))}
        </div>
        {practice ? (
          <div className="pf-fingers">
            <span>
              <b>L</b> Left hand
            </span>
            <span>
              <b>R</b> Right hand
            </span>
            <p>1 Thumb　2 Index　3 Middle　4 Ring　5 Little</p>
          </div>
        ) : (
          <p className="pf-muted">Drag to swap · Double-click to rename · MIDI 36 = C1</p>
        )}
        {selected && !practice && (
          <div className="pf-details">
            <div className="pf-row pf-between">
              {editing && pad ? (
                <input
                  autoFocus
                  aria-label="Pad name"
                  defaultValue={pad.name}
                  maxLength={30}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setEditing(false);
                  }}
                  onBlur={(e) => {
                    change(() => editPad(project, page, pad.key, { name: e.target.value }));
                    setEditing(false);
                  }}
                />
              ) : (
                <b>
                  {pad?.name ?? selected.voice}　{pad && pad.finger} · {roleLabel[selected.role]}
                </b>
              )}
              {pad && !practice && (
                <button
                  className="pf-link pf-row"
                  onClick={() => change(() => editPad(project, page, pad.key, { lock: !pad.locked }))}
                >
                  {pad.locked ? <Unlock size={13} /> : <Lock size={13} />}
                  {pad.locked ? 'Unlock' : 'Lock position'}
                </button>
              )}
            </div>
            <p>
              Source {selected.voice} · {source.pitch} {midiNoteToName(source.pitch)}{' '}
              {pad && '· Pad ' + pad.note + ' ' + midiNoteToName(pad.note)}
              {selected.role === 'instrument' && ' · Emits ' + source.pitch}
              {selected.held ? ' · Hold' : ''}
            </p>
            <details>
              <summary>
                {selected.sources.length} source {selected.sources.length === 1 ? 'note' : 'notes'} ·{' '}
                {selected.reason}
              </summary>
              {selected.sources.map((i) => {
                const n = song.notes[i];
                return (
                  <p key={i}>
                    #{i} · pitch {n.pitch} · tick {n.tick} · {n.duration} ticks · velocity {n.velocity}
                  </p>
                );
              })}
            </details>
          </div>
        )}
      </section>
      <div className="pf-stack">
        {practice && (
          <section className="pf-panel pf-coach">
            <div className="pf-row pf-between">
              <h2 className="pf-row">
                <Timer size={19} />
                Practice track
              </h2>
              <div className="pf-toggle">
                <button aria-pressed={!showMidi} onClick={() => setShowMidi(false)}>
                  Live guide
                </button>
                <button aria-pressed={showMidi} onClick={() => setShowMidi(true)}>
                  All MIDI
                </button>
              </div>
            </div>
            {!showMidi && (
              <PracticeTrack
                shortcuts={shortcuts}
                song={song}
                page={page}
                tick={tick}
                actions={live}
                route={route}
                onSelect={select}
              />
            )}
            {upcoming[0] && (
              <div className="pf-upcoming">
                <ArrowRight size={15} /> <b>Bar {barAt(song, upcoming[0].tick) + 1}</b>
                {upcoming[0].text}
              </div>
            )}
          </section>
        )}
        {(!practice || showMidi) && (
          <section className="pf-panel pf-midi">
            <div className="pf-row pf-between">
              <h2 className="pf-row">
                <Activity size={18} />
                Performance MIDI
              </h2>
              <div className="pf-row">
                <select
                  aria-label="Timeline zoom"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                >
                  <option value={1}>1 bar</option>
                  <option value={2}>2 bars</option>
                  <option value={4}>4 bars</option>
                </select>
                <button
                  className="pf-btn"
                  aria-label="Previous bars"
                  disabled={start === page.start}
                  onClick={() => inspect(ticks[start - zoom])}
                >
                  <ChevronLeft size={14} />
                </button>
                Bars {start + 1}–{end}{' '}
                <button
                  className="pf-btn"
                  aria-label="Next bars"
                  disabled={end === page.end}
                  onClick={() => inspect(ticks[end])}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
            <div className="pf-lanes">
              <div className="pf-lane">
                <span>{song.ppq} PPQ</span>
                <div className="pf-lane-body">
                  {Array.from({ length: end - start }, (_, i) => i + start).map((b) => (
                    <button
                      key={b}
                      className="pf-bar"
                      style={{ left: pct(ticks[b]), width: ((ticks[b + 1] - ticks[b]) * 100) / width + '%' }}
                      onClick={() => {
                        inspect(ticks[b]);
                        setSelection({});
                      }}
                    >
                      {b + 1}
                    </button>
                  ))}
                </div>
              </div>
              {lanes.map(({ v, hits }) => {
                const manual = hits.some((a) => a.key);
                const backing = hits.some((a) => a.role === 'backing');
                const slots = new Map<number, number>();
                const polyphony = new Map<number, number>();
                for (const a of hits) polyphony.set(a.tick, (polyphony.get(a.tick) ?? 0) + 1);
                return (
                  <div className="pf-lane" key={v.id}>
                    <span title={v.id}>
                      <i style={{ background: manual ? colors[v.family] : colors.backing }} />
                      <b>{v.name}</b>
                      <small>{manual ? (backing ? 'Mix' : 'Live') : backing ? 'Back' : 'Off'}</small>
                    </span>
                    <div
                      className="pf-lane-body"
                      style={{ backgroundSize: (100 * song.ppq) / width + '% 100%' }}
                      onClick={(e) => {
                        const box = e.currentTarget.getBoundingClientRect();
                        inspect(Math.floor(ticks[start] + ((e.clientX - box.left) / box.width) * width));
                        setSelection({});
                      }}
                    >
                      {hits.map((a) => {
                        const n = song.notes[a.sources[0]];
                        const slot = slots.get(a.tick) ?? 0;
                        slots.set(a.tick, slot + 1);
                        const poly = polyphony.get(a.tick)!;
                        const focused = a.key && a.key === pad?.key;
                        const linked = a.tick === selected?.tick && selection.id !== undefined;
                        return (
                          <button
                            key={a.id}
                            data-event={a.id}
                            data-key={a.key}
                            className={'pf-hit' + (focused ? ' focused' : '') + (linked ? ' linked' : '')}
                            aria-label={v.name + ' ' + roleLabel[a.role] + ' tick ' + a.tick}
                            style={{
                              left: pct(a.tick),
                              width: (Math.min(a.duration, ticks[end] - a.tick) * 100) / width + '%',
                              background:
                                a.role === 'backing'
                                  ? colors.backing
                                  : a.role === 'omit'
                                    ? '#656675'
                                    : colors[v.family],
                              top: 5 + (slot * 18) / poly,
                              height: Math.max(3, 18 / poly - 1),
                              minWidth: a.key ? 17 : 5,
                            }}
                            title={`${roleLabel[a.role]} · ${a.finger ?? ''} · ${a.pad ? 'Pad ' + a.pad : 'Pitch ' + n.pitch} · ${a.sources.length} notes · ${a.reason}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              select(a);
                            }}
                          >
                            {a.finger}
                          </button>
                        );
                      })}
                      <i style={{ left: pct(tick) }} />
                    </div>
                  </div>
                );
              })}
            </div>
            {!lanes.length && <p className="pf-muted">Rest · no new notes in these bars</p>}
            <div className="pf-row pf-between pf-foot">
              <span>
                {live.length} gestures · {page.actions.filter((a) => a.role === 'backing').length} backing notes
              </span>
              <span>
                {instrument ? 'Instrument · ' + instrument.name : 'Rack'} · {page.name}
              </span>
            </div>
          </section>
        )}
        {feature && featureEnd && (
          <section className="pf-panel pf-handoff">
            <div className="pf-row pf-between">
              <h2 className="pf-row">
                <Music2 size={17} />
                Instrument handoff
              </h2>
              <button
                className="pf-link pf-jump"
                onClick={() =>
                  practiceRange({ start: barAt(song, feature.tick), end: ticks.indexOf(featureEnd.tick) })
                }
              >
                Practice riff →
              </button>
            </div>
            {page.cues
              .filter((c) => c.type === 'route' || c.type === 'macro')
              .map((c) => (
                <button
                  className="pf-cue"
                  key={c.tick + c.type}
                  onClick={() => inspect(Math.min(c.tick, ticks[song.bars] - 1))}
                >
                  <b>Bar {ticks.indexOf(c.tick) === song.bars ? 'end' : barAt(song, c.tick) + 1}</b> {c.text}
                </button>
              ))}
            {macro && (
              <label className="pf-row pf-macro">
                <SlidersHorizontal size={16} />
                {macro.name} · {macro.parameter}
                <input
                  key={macro.tick}
                  type="range"
                  min={macro.min}
                  max={macro.max}
                  defaultValue={macro.start}
                  onChange={(e) => audio.setMacro(macro.voice, +e.target.value)}
                />
                Configured {macro.start} · {macro.min}–{macro.max} · {macro.reset}
              </label>
            )}
          </section>
        )}
        {!practice && (
          <section className="pf-panel pf-analysis">
            <div className="pf-row pf-between">
              <h2 className="pf-row">
                <Hand size={17} />
                Hand travel
              </h2>
              <span className="pf-muted">Natural Pose → optimized · pad units</span>
            </div>
            <div className="pf-comparison">
              {(['left', 'right'] as const).map((h) => (
                <div key={h}>
                  <p>{h === 'left' ? 'Left' : 'Right'} hand</p>
                  <b>
                    {baseline[h].toFixed(1)} → {metrics[h].toFixed(1)}
                  </b>
                </div>
              ))}
              <div>
                <p>Anchor moves</p>
                <b>
                  {baseline.anchorRelocations} → {metrics.anchorRelocations}
                </b>
              </div>
              <div>
                <p>Conflicts</p>
                <b>
                  {baseline.conflicts.length} → {metrics.conflicts.length}
                </b>
              </div>
            </div>
            <p>
              {page.pads
                .filter(
                  (p) =>
                    ['snare', 'kick'].includes(voices.find((v) => v.id === p.voice)!.role) &&
                    (p.role === 'pad' || !page.pads.some((k) => k.voice === p.voice && k.role === 'pad')),
                )
                .map((p) => p.name + ' ' + p.finger + ' on ' + p.note)
                .join(' · ') || 'No live kick or snare in this bank.'}
            </p>
            {shifted > 0.1 && (
              <p>
                Travel rises by {shifted.toFixed(1)} pad units. The search also weighs grip, anchor stability
                and finger alignment.
              </p>
            )}
            <details>
              <summary className={issues.length ? 'pf-warn' : ''}>
                {metrics.difficult.length} difficult transitions ·{' '}
                {page.issues.length + metrics.conflicts.length} unresolved · Show details
              </summary>
              <p>
                Same gestures and locks. Travel follows each hand’s strike center. Quick repeats under 120 ms
                and short releases under 45 ms need care.
              </p>
              {issues.map((c, i) => (
                <button key={i} className="pf-cue" onClick={() => inspect(c.tick)}>
                  Bar {barAt(song, c.tick) + 1} · {c.reason}
                  {c.gapMs != null && ' · ' + c.gapMs + ' ms · ' + c.from + ' → ' + c.to}
                </button>
              ))}
            </details>
          </section>
        )}
      </div>
    </div>
  );
}
