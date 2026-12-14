import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ChevronDown,
  Clock3,
  Download,
  FolderClosed,
  Grid2X2,
  Headphones,
  HelpCircle,
  LayoutGrid,
  List,
  Music2,
  Play,
  Search,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import type { Manifest } from '../../performance/types';
import { songClock } from '../../performance/timing';
import { PerformanceSynth } from './performanceSynth';
import { importSong } from '../../performance/importSong';
import controller from './art/controller.webp';
import './discovery.css';

const art = import.meta.glob<string>('./art/*.webp', { query: '?url', eager: true, import: 'default' });
export const cover = (id: string) => art['./art/' + id + '.webp'];
export const sourcesRoot = import.meta.env.BASE_URL + 'performances/';
export type Sources = Record<string, string>;

export async function load(url: string, sources?: Sources) {
  const res = await fetch(sources?.[url] ?? sourcesRoot + url);
  if (!res.ok) throw Error('Could not open ' + url);
  return res;
}

export function Brand() {
  return (
    <span className="pd-logo">
      <svg viewBox="0 0 36 32" aria-hidden="true" fill="currentColor">
        <path d="M1 14a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM10 6a3 3 0 0 1 6 0v20a3 3 0 0 1-6 0zM19 10a3 3 0 0 1 6 0v12a3 3 0 0 1-6 0zM28 14a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0z" />
      </svg>
      PushFlow
    </span>
  );
}

export function Help() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="pd-help"
        aria-label="Practice guide"
        title="Practice guide"
        onClick={() => dialog.current?.showModal()}
      >
        <HelpCircle size={21} />
      </button>
      <dialog className="pd-guide" ref={dialog} aria-label="Practice guide">
        <button className="pd-close" aria-label="Close guide" onClick={() => dialog.current?.close()}>
          <X size={21} />
        </button>
        <span className="pd-kicker">
          <Headphones size={16} /> Practice guide
        </span>
        <h2>Learn a section</h2>
        <h3>1. Listen for the groove</h3>
        <p>
          Open a song and choose a section. Listen to the reference to hear all parts together. The preview uses
          synth sounds.
        </p>
        <h3>2. Find your pads</h3>
        <p>
          Start with Simple for drums. Hybrid adds bass and fills. Expressive gives you more individual hits.
          Match the colors on the timeline to the pads.
        </p>
        <p>
          L and R indicate your hands. Fingers run from 1 for your thumb to 5 for your little finger. L2 means
          left index.
        </p>
        <h3>3. Play along</h3>
        <p>
          In Rehearsal, slow the tempo, turn on Loop and press Play along. The backing leaves your part open.
          Tap the pads or turn on Keyboard to play the marked keys together. Hold sustained notes until release.
        </p>
        <button className="pd-action pd-go" onClick={() => dialog.current?.close()}>
          Got it
        </button>
      </dialog>
    </>
  );
}

export function LibraryNav({
  projects,
  offline,
  children,
}: {
  projects?: boolean;
  offline?: boolean;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <header className="pd-nav">
      <div className="pd-container">
        <Brand />
        <nav aria-label="Library">
          {!offline && (
            <button aria-current={projects ? 'page' : undefined} onClick={() => navigate('/')}>
              <FolderClosed size={17} />
              My projects
            </button>
          )}
          <button aria-current={projects ? undefined : 'page'} onClick={() => navigate('/performances')}>
            <LayoutGrid size={17} />
            Performance Gallery
          </button>
        </nav>
        <div className="pd-tools">
          {children}
          <Help />
        </div>
      </div>
    </header>
  );
}

export function Banner({ children }: { children: ReactNode }) {
  return (
    <section className="pd-banner">
      <svg className="pd-lines" viewBox="0 0 1280 300" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 25 }, (_, i) => (
          <path
            key={i}
            d={`M200 ${340 + i * 3} C 575 ${318 - i * 10}, 546 ${121 + i * 11}, 784 ${126 + i * 5} S 1125 ${326 - i * 15}, 1360 ${72 - i * 5}`}
          />
        ))}
      </svg>
      <img className="pd-instrument" alt="" src={controller} />
      <div className="pd-copy">{children}</div>
    </section>
  );
}

// One preview at a time. Play four bars from the source file, without spinning up the arranger.
function usePreview(sources?: Sources) {
  const [playing, setPlaying] = useState('');
  const [error, setError] = useState('');
  const current = useRef<AudioContext>();
  const timer = useRef<number>();
  function dispose() {
    clearTimeout(timer.current);
    void current.current?.close();
    current.current = undefined;
  }
  useEffect(() => dispose, []);
  function stop() {
    dispose();
    setPlaying('');
  }
  async function preview(hint: Manifest) {
    stop();
    setError('');
    if (playing === hint.id) return;
    let ctx: AudioContext | undefined;
    try {
      current.current = ctx = new AudioContext();
      setPlaying(hint.id);
      await ctx.resume();
      const bytes = await (await load(hint.id + '.mid', sources)).arrayBuffer();
      if (current.current !== ctx) return;
      const song = importSong(new Uint8Array(bytes), hint.title, hint);
      const start = song.sections.find((s) => s.name === 'Drop A')?.start ?? 0;
      const a = song.barTicks[start],
        b = song.barTicks[Math.min(song.bars, start + 4)];
      const { seconds } = songClock(song);
      const synth = new PerformanceSynth(ctx, song.voices);
      const from = ctx.currentTime + 0.055;
      for (const n of song.notes) {
        if (n.tick < a || n.tick >= b) continue;
        synth.strike(
          n,
          from + seconds(n.tick) - seconds(a),
          seconds(Math.min(b, n.tick + n.duration)) - seconds(n.tick),
        );
      }
      timer.current = window.setTimeout(stop, (seconds(b) - seconds(a) + 0.24) * 1000);
    } catch {
      if (current.current === ctx) {
        stop();
        setError('Preview unavailable. Check browser audio permissions and try again.');
      }
    }
  }
  return { playing, preview, error, stop };
}

const focuses: Record<string, string> = {
  'low-lantern': 'Drums',
  ratchet: 'Bass',
  'glass-tide': 'Melody',
  'stone-skips': 'Drums',
  'arc-weld': 'Bass',
  'slip-current': 'Bass',
  'cut-vowels': 'Melody',
  'night-bloom': 'Melody',
  'fault-lines': 'Drums',
  relay: 'Drums',
};

function duration(song: Manifest) {
  const s = Math.round((song.bars * 4 * 60) / song.bpm);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function Discover({
  catalog,
  sources,
  picks = false,
}: {
  catalog: Manifest[];
  sources?: Sources;
  picks?: boolean;
}) {
  const { playing, preview, error, stop } = usePreview(sources);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState('All skills');
  const [list, setList] = useState(false);
  const featured = catalog.find((s) => s.id === 'relay');
  const songs = picks
    ? catalog.slice(0, 5)
    : catalog.filter(
        (s) =>
          [s.title, s.style, s.key, s.bpm, focuses[s.id]]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase().trim()) &&
          (focus === 'All skills' || (focus === 'Handoffs' ? s.features.length > 0 : focuses[s.id] === focus)),
      );
  const isPlaying = featured && playing === featured.id;
  return (
    <>
      {!picks && featured && (
        <Banner>
          <span className="pd-kicker">
            <Activity size={18} />
            Featured session
          </span>
          <h1>{featured.title}</h1>
          <div className="pd-meta">
            <span>
              <Music2 />
              {featured.bpm} BPM
            </span>
            <span>{featured.key}</span>
            <span>{featured.bars} bars</span>
          </div>
          <p>Switch from live drums to a synth riff and back on the beat.</p>
          <div className="pd-actions">
            <Link
              className="pd-action pd-go"
              to={'/performances/' + featured.id + '?practice=1'}
              onClick={stop}
            >
              <Play size={16} fill="currentColor" />
              Start practice
            </Link>
            <button
              className="pd-action pd-secondary"
              onClick={() => preview(featured)}
              aria-pressed={isPlaying}
            >
              {isPlaying ? <Square size={15} fill="currentColor" /> : <Headphones size={17} />}
              {isPlaying ? 'Stop preview' : 'Preview'}
            </button>
          </div>
        </Banner>
      )}
      <section className="pd-library">
        <div className="pd-browse">
          <h2>
            {picks ? 'Songs to try' : 'Song library'}
            {!picks && <span>{songs.length}</span>}
          </h2>
          {picks ? (
            <Link to="/performances">
              View all songs <ArrowRight size={16} />
            </Link>
          ) : (
            <div className="pd-filter">
              <label className="pd-search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="Search songs"
                  placeholder="Search songs"
                  value={query}
                  onChange={(e) => {
                    stop();
                    setQuery(e.target.value);
                  }}
                />
              </label>
              <label className="pd-category">
                <SlidersHorizontal size={16} />
                <select
                  aria-label="Filter by skill"
                  value={focus}
                  onChange={(e) => {
                    stop();
                    setFocus(e.target.value);
                  }}
                >
                  {['All skills', 'Drums', 'Bass', 'Melody', 'Handoffs'].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </label>
              <div className="pd-views">
                <button
                  aria-pressed={!list}
                  aria-label="Grid view"
                  title="Grid view"
                  onClick={() => setList(false)}
                >
                  <Grid2X2 size={17} />
                </button>
                <button
                  aria-pressed={list}
                  aria-label="List view"
                  title="List view"
                  onClick={() => setList(true)}
                >
                  <List size={19} />
                </button>
              </div>
            </div>
          )}
        </div>
        {error && (
          <p className="pd-message" role="alert">
            {error}
          </p>
        )}
        <div className={'pf-collection' + (list ? ' pd-list' : '')}>
          {songs.map((s) => (
            <article key={s.id} className={playing === s.id ? 'is-preview' : ''}>
              <Link
                to={'/performances/' + s.id}
                onClick={stop}
                className="pd-song"
                aria-label={'Open ' + s.title}
              >
                <div className="pd-cover">
                  <img alt="" src={cover(s.id)} />
                </div>
                <div className="pd-info">
                  <h3>{s.title}</h3>
                  <p>{s.style}</p>
                  <div className="pd-meta">
                    <span>
                      <Music2 />
                      {s.bpm} BPM
                    </span>
                    <span>
                      <Clock3 />
                      {duration(s)}
                    </span>
                    {list && (
                      <>
                        <span>{s.key}</span>
                        <span>{s.bars} bars</span>
                      </>
                    )}
                  </div>
                </div>
              </Link>
              <button
                className="pd-listen"
                aria-label={(playing === s.id ? 'Stop preview of ' : 'Preview ') + s.title}
                title="Preview four bars"
                onClick={() => preview(s)}
              >
                {playing === s.id ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
              </button>
              <a
                className="pd-download"
                href={sources?.[s.id + '.mid'] ?? sourcesRoot + s.id + '.mid'}
                download={s.id + '.mid'}
                title="Download source MIDI"
                aria-label={'Download ' + s.title + ' MIDI'}
              >
                <Download size={16} />
              </a>
            </article>
          ))}
        </div>
        {!songs.length && !!catalog.length && (
          <div className="pd-empty">
            <h3>No matching songs</h3>
            <button
              className="pd-action"
              onClick={() => {
                setFocus('All skills');
                setQuery('');
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        {!picks && (
          <p className="pd-caption">
            Synthesized previews · Open a song to explore the pads, practice or export a performance.
          </p>
        )}
      </section>
    </>
  );
}

export function PracticePicks() {
  const [catalog, setCatalog] = useState<Manifest[]>([]);
  useEffect(() => {
    void load('catalog.json')
      .then((r) => r.json())
      .then(setCatalog)
      .catch(() => setCatalog([]));
  }, []);
  return catalog.length ? <Discover catalog={catalog} picks /> : null;
}
