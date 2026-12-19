import { download } from './download';
import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Download,
  Undo2,
  Play,
  Square,
  Repeat,
  Headphones,
  Check,
  Hammer,
  LayoutGrid,
  Music2,
  Map,
  SlidersHorizontal,
  Package,
  Activity,
} from 'lucide-react';
import { Brand } from '../components/shared/Brand';
import { cover, Help } from './Discovery';
import { archive } from '../../performance/export';
import { arrange } from '../../performance/planner';
import { inRange, setPreset, settingsAt } from '../../performance/project';
import { barAt } from '../../performance/timing';
import { type Plan, type Project, presets, type Range } from '../../performance/types';
import { usePlayback } from './usePlayback';
import { Workspace } from './Workspace';
import { SongMap, PlanControls, Assets } from './Panels';

const tabs = ['Song map', 'Plan', 'Workspace', 'Rehearsal', 'Build & assets'] as const;
const symbols = [Map, SlidersHorizontal, LayoutGrid, Headphones, Package];

// Activity per eighth of a bar. Use the original velocities so the section
// overview remains recognizable when the player changes complexity.
function activity(song: Project['song']) {
  const values = Array<number>(song.bars * 8).fill(0);
  for (const note of song.notes) {
    const bar = barAt(song, note.tick);
    const length = song.barTicks[bar + 1] - song.barTicks[bar];
    const index = 8 * bar + Math.min(7, Math.floor((8 * (note.tick - song.barTicks[bar])) / length));
    values[index] += note.velocity;
  }
  const peak = values.reduce((a, b) => Math.max(a, b), 1);
  return values.map((value) => Math.round(1 + 12 * Math.sqrt(value / peak)));
}
export type Change = (project: Project | (() => Project)) => void;
type Window = 'Section' | 'Transition' | 'Song' | 'Passage';

export function Studio({
  initial,
  onClose,
  startPractice,
}: {
  initial: Plan;
  onClose: () => void;
  startPractice?: boolean;
}) {
  const [working, setWorking] = useState(initial);
  const [built, setBuilt] = useState(initial);
  const [proposal, setProposal] = useState<Plan>();
  const [history, setHistory] = useState<Plan[]>([]);
  const [tab, setTab] = useState<(typeof tabs)[number]>(startPractice ? 'Rehearsal' : 'Workspace');
  const plan = proposal ?? working;
  const { project, pages } = plan;
  const { song, settings } = project;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const peaks = useMemo(() => activity(song), [song]);
  const [cursor, setCursor] = useState(song.barTicks[pages.find((p) => p.name === 'Drop A')?.start ?? 0]);
  const [follow, setFollow] = useState(false);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState(1);
  const [keyboard, setKeyboard] = useState(false);
  const sections = useRef<HTMLDivElement>(null);
  const [countIn, setCountIn] = useState(true);
  const [scope, setScope] = useState<Window>('Section');
  const [passage, setPassage] = useState<Range>({ start: 0, end: 1 });
  const [error, setError] = useState('');
  const audio = usePlayback(plan);
  const tick = audio.playing && follow ? audio.tick : cursor;
  const bar = barAt(song, tick);
  const page = pages.find((p) => inRange(p, bar)) ?? pages[0];
  const active = audio.playing ? pages.find((p) => inRange(p, barAt(song, audio.tick))) : undefined;
  useEffect(() => {
    const row = sections.current;
    const button = row?.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    if (row && button) {
      const offset = button.getBoundingClientRect().left - row.getBoundingClientRect().left;
      if (offset < 0 || offset + button.offsetWidth > row.clientWidth)
        row.scrollLeft += offset - (row.clientWidth - button.offsetWidth) / 2;
    }
  }, [page.bank]);
  const dirty = plan.version !== built.version;
  const local = settingsAt(project, bar);
  const unresolved = pages.reduce((count, p) => count + p.issues.length + p.metrics.conflicts.length, 0);
  const changes = pages.filter((p, i) => built.pages[i]?.version !== p.version);
  const rehearsal = tab === 'Rehearsal';
  const inspect = (t: number) => {
    setFollow(false);
    setCursor(t);
  };
  const choose = (index: number) => {
    inspect(song.barTicks[index]);
    setScope('Section');
  };
  const stop = () => {
    if (audio.playing && follow) setCursor(audio.tick);
    audio.stop();
    setFollow(false);
  };
  function listen(mode: 'practice' | 'reference' | 'source', range?: Range) {
    const start =
      range?.start ??
      (scope === 'Song'
        ? 0
        : scope === 'Transition'
          ? Math.max(page.start, page.end - 2)
          : scope === 'Passage'
            ? passage.start
            : page.start);
    const end =
      range?.end ??
      (scope === 'Song'
        ? song.bars
        : scope === 'Transition'
          ? Math.min(song.bars, page.end + 2)
          : scope === 'Passage'
            ? passage.end
            : page.end);
    setCursor(song.barTicks[start]);
    setFollow(true);
    audio.play(mode, song.barTicks[start], song.barTicks[end], rate, loop, countIn && mode === 'practice');
  }

  function commit(next: Plan) {
    stop();
    setHistory((h) => [...h.slice(-19), working]);
    setWorking(next);
    setProposal(undefined);
    setError('');
  }
  function attempt(fn: () => void) {
    try {
      setError('');
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const change: Change = (edit) =>
    attempt(() => {
      const next = arrange(typeof edit === 'function' ? edit() : edit, plan);
      if (proposal) setProposal(next);
      else commit(next);
    });
  function undo() {
    stop();
    setError('');
    if (proposal) {
      setProposal(undefined);
      return;
    }
    setWorking(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  }
  function rebuild() {
    // Rendering a draft never changes the committed performance copy.
    // Reconcile the affected revisions, then publish one coherent version.
    attempt(() => setBuilt(arrange(working.project, working)));
  }
  const exportAll = () =>
    attempt(() =>
      download(song.id + '-' + settings.preset + '-' + plan.version + '.zip', archive(plan, built.version)),
    );
  const browseTab = (next: typeof tab) => {
    setTab(next);
    setError('');
  };
  const beats = [...song.meters].reverse().find((m) => m.tick <= tick)?.numerator ?? 4;
  const beat = Math.floor(
    ((tick - song.barTicks[bar]) * beats) / (song.barTicks[bar + 1] - song.barTicks[bar]),
  );
  const runningPractice = audio.playing && audio.mode === 'practice';
  const listening = audio.playing && !runningPractice;
  const shared = { plan, page, bar, change, choose };

  return (
    <main className="pf-studio">
      <header className="pf-row pf-between pf-top">
        <button
          className="pf-brand"
          onClick={onClose}
          title="Back to Performance Gallery"
          aria-label="Back to Performance Gallery"
        >
          <ArrowLeft size={18} />
          <Brand />
        </button>
        <nav className="pf-row" aria-label="Performance">
          {tabs.map((t, i) => {
            const Icon = symbols[i];
            return (
              <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => browseTab(t)}>
                <Icon size={16} />
                {t}
              </button>
            );
          })}
        </nav>
        <div className="pf-row">
          <button
            className="pf-btn"
            disabled={!history.length && !proposal}
            aria-label="Undo"
            title="Undo"
            onClick={undo}
          >
            <Undo2 size={15} />
          </button>
          {dirty ? (
            <button className="pf-btn pf-primary" disabled={!!proposal} onClick={rebuild}>
              <Hammer size={15} />
              Rebuild {changes.length || ''}
            </button>
          ) : (
            <button className="pf-btn pf-primary" onClick={exportAll}>
              <Download size={15} />
              Export ZIP
            </button>
          )}
          <Help />
        </div>
      </header>
      <div className="pf-row pf-between pf-song">
        <div className="pf-row pf-song-title">
          {cover(song.id) ? (
            <img src={cover(song.id)} alt="" />
          ) : (
            <span className="pf-file-icon">
              <Music2 />
            </span>
          )}
          <div>
            <h1>{song.title}</h1>
            <div className="pd-meta">
              <span>
                <Music2 />
                {song.bpm} BPM
              </span>
              <span>{song.key}</span>
              <span>{song.bars} bars</span>
            </div>
          </div>
        </div>
        <div className="pf-row pf-level">
          {dirty && <span className="pf-warn">{proposal ? 'Agent proposal' : 'Rebuild needed'}</span>}
          <div className="pf-toggle" aria-label="Song complexity">
            {presets.map((p, i) => (
              <button
                key={p}
                aria-pressed={p === settings.preset}
                onClick={() => {
                  if (p !== settings.preset) change(setPreset(project, p));
                }}
              >
                <span className="pf-level-icon" aria-hidden>
                  {[0, 1, 2].map((n) => (
                    <i key={n} style={{ height: 5 + n * 4, opacity: n <= i ? 1 : 0.22 }} />
                  ))}
                </span>
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>
      {proposal && (
        <div className="pf-alert pf-row pf-between">
          <span>Previewing a proposal · Edit settings in Plan, then audition the reference.</span>
          <div className="pf-row">
            <button className="pf-btn" onClick={undo}>
              Discard
            </button>
            <button className="pf-btn pf-primary" onClick={() => commit(proposal)}>
              <Check size={15} />
              Apply proposal
            </button>
          </div>
        </div>
      )}
      {unresolved > 0 && (
        <div className="pf-alert" role="status">
          {unresolved} unresolved choices or hand conflicts.{' '}
          <button className="pf-link" onClick={() => browseTab('Build & assets')}>
            Review details
          </button>
        </div>
      )}
      {(error || audio.error) && (
        <p role="alert" className="pf-alert">
          {error || audio.error}
        </p>
      )}
      <div className="pf-sections" ref={sections} aria-label="Song sections">
        {pages.map((p) => (
          <button
            key={p.bank}
            aria-pressed={p === page}
            style={{ flex: p.end - p.start }}
            title={p.name + ' · bars ' + (p.start + 1) + '–' + p.end}
            onClick={() => choose(p.start)}
          >
            <div>
              <b>{p.name}</b>
              <span>
                {p.start + 1}–{p.end}
              </span>
            </div>
            <svg
              className="pf-activity"
              aria-hidden
              viewBox={'0 0 ' + (p.end - p.start) * 16 + ' 28'}
              preserveAspectRatio="none"
            >
              <path
                d={peaks
                  .slice(p.start * 8, p.end * 8)
                  .map((v, i) => 'M' + (i * 2 + 1) + ' ' + (14 - v) + 'v' + 2 * v)
                  .join('')}
              />
            </svg>
            {p === active && (
              <i
                style={{
                  width:
                    (100 * (audio.tick - song.barTicks[p.start])) /
                      (song.barTicks[p.end] - song.barTicks[p.start]) +
                    '%',
                }}
              />
            )}
          </button>
        ))}
      </div>
      <div className="pf-row pf-between pf-transport">
        <div className="pf-row">
          <button
            className="pf-btn pf-primary"
            aria-label={runningPractice ? 'Stop' : 'Play along'}
            title={runningPractice ? 'Stop' : 'Play with backing only'}
            onClick={() => {
              if (runningPractice) return stop();
              browseTab('Rehearsal');
              listen('practice');
            }}
          >
            {runningPractice ? (
              <Square size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            {runningPractice ? 'Stop' : 'Play along'}
          </button>
          <button
            className="pf-btn pf-listen"
            title="Listen to the whole arrangement"
            aria-label={listening ? 'Stop' : 'Play reference'}
            onClick={() => (listening ? stop() : listen('reference'))}
          >
            {listening ? <Square size={14} fill="currentColor" /> : <Headphones size={16} />}
            {listening ? 'Stop' : 'Reference'}
          </button>
          <div className="pf-beats">
            <strong>{audio.remaining ? 'Count ' + audio.remaining : 'Bar ' + (bar + 1)}</strong>
            {beats <= 12 && (
              <div aria-hidden>
                {Array.from({ length: beats }, (_, i) => (
                  <i key={i} className={(audio.remaining ? beats - audio.remaining : beat) === i ? 'on' : ''} />
                ))}
              </div>
            )}
          </div>
          <button
            className="pf-btn"
            aria-label="Loop"
            title="Loop the playback range"
            aria-pressed={loop}
            onClick={() => {
              stop();
              setLoop(!loop);
            }}
          >
            <Repeat size={15} />
          </button>
          <select
            aria-label="Playback range"
            value={scope}
            onChange={(e) => {
              stop();
              setScope(e.target.value as Window);
              setPassage({ start: bar, end: Math.min(bar + 2, page.end) });
            }}
          >
            <option>Section</option>
            <option>Passage</option>
            <option>Transition</option>
            <option>Song</option>
          </select>
          {scope === 'Passage' && (
            <>
              <input
                type="number"
                aria-label="First practice bar"
                value={passage.start + 1}
                min={1}
                max={passage.end}
                onChange={(e) => {
                  stop();
                  setPassage({
                    ...passage,
                    start: Math.max(0, Math.min(+e.target.value - 1, passage.end - 1)),
                  });
                }}
              />
              to{' '}
              <input
                type="number"
                aria-label="Last practice bar"
                value={passage.end}
                min={passage.start + 1}
                max={song.bars}
                onChange={(e) => {
                  stop();
                  setPassage({
                    ...passage,
                    end: Math.min(song.bars, Math.max(+e.target.value, passage.start + 1)),
                  });
                }}
              />
            </>
          )}
        </div>
        <div className="pf-row">
          {audio.playing && !follow && (
            <button className="pf-link" onClick={() => setFollow(true)}>
              Follow active {active?.bank}
            </button>
          )}
          {rehearsal && (
            <label>
              <input type="checkbox" checked={countIn} onChange={() => setCountIn(!countIn)} /> Count in
            </label>
          )}
          <select
            aria-label="Practice tempo"
            value={rate}
            onChange={(e) => {
              stop();
              setRate(+e.target.value);
            }}
          >
            {[0.5, 0.65, 0.75, 0.85, 0.9, 1, 1.1].map((r) => (
              <option key={r} value={r}>
                {Math.round(r * 100)}% · {Math.round(song.bpm * r)} BPM
              </option>
            ))}
          </select>
          <span className="pf-muted pf-row pf-sound">
            <Activity size={15} />
            {audio.playing
              ? audio.mode === 'practice'
                ? 'Backing only'
                : audio.mode === 'source'
                  ? 'Source'
                  : 'Reference'
              : 'Synth preview'}
          </span>
        </div>
      </div>
      {tab === 'Song map' && <SongMap {...shared} preview={() => listen('source')} />}
      {tab === 'Plan' && (
        <PlanControls
          {...shared}
          propose={(next) => attempt(() => setProposal(arrange(next, working)))}
          preview={(r) => listen('reference', r)}
          proposing={!!proposal}
        />
      )}
      {(tab === 'Workspace' || rehearsal) && (
        <Workspace
          key={page.bank}
          {...shared}
          audio={audio}
          tick={tick}
          practice={rehearsal}
          keyboard={keyboard}
          toggleKeyboard={() => setKeyboard(!keyboard)}
          inspect={inspect}
          canPlay={!audio.playing || (active === page && follow)}
          practiceRange={(range) => {
            setPassage(range);
            setScope('Passage');
            browseTab('Rehearsal');
            inspect(song.barTicks[range.start]);
          }}
        />
      )}
      {tab === 'Build & assets' && (
        <Assets {...shared} built={built} rebuild={rebuild} exportAll={exportAll} proposing={!!proposal} />
      )}
      <footer className="pf-muted">
        <span>
          {page.bank} · {local.settings.preset}
        </span>
        <span>Export a ZIP to keep your edits. Audio uses a built-in synth.</span>
        <span className={dirty ? 'pf-warn' : ''}>
          {dirty ? 'Rebuild to update exports' : 'Built · ' + plan.version}
        </span>
      </footer>
    </main>
  );
}
