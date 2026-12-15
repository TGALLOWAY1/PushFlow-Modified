import { useState } from 'react';
import {
  Download,
  Wand2,
  Lock,
  Unlock,
  SlidersHorizontal,
  Map,
  Play,
  Layers,
  Headphones,
  Package,
  ListMusic,
  ShieldCheck,
} from 'lucide-react';
import { colors, guide } from '../../performance/guide';
import { roleDetails } from '../../performance/importSong';
import { barAt } from '../../performance/timing';
import {
  clearRange,
  clearVoice,
  editRange,
  setPreset,
  mergeSection,
  propose,
  settingsAt,
  splitSection,
} from '../../performance/project';
import {
  presets,
  type Page,
  type Plan,
  type Project,
  type Range,
  type Role,
  type Settings,
  type VoiceRole,
} from '../../performance/types';
import type { Change } from './Studio';
import { download } from './download';

interface Props {
  plan: Plan;
  page: Page;
  bar: number;
  change: Change;
  choose: (bar: number) => void;
}
const roles: Record<Role, string> = {
  pad: 'Live pad',
  phrase: 'Manual phrase',
  instrument: 'Instrument',
  backing: 'Backing',
  omit: 'Omit',
};
const voices: VoiceRole[] = [
  'kick',
  'snare',
  'percussion',
  'hat',
  'crash',
  'sub',
  'bass',
  'lead',
  'chord',
  'chop',
  'fx',
];

export function SongMap({ plan, page, bar, change, choose, preview }: Props & { preview: () => void }) {
  const { project } = plan;
  const { song } = project;
  const [split, setSplit] = useState(bar + 2);
  return (
    <div className="pf-columns">
      <section className="pf-panel">
        <div className="pf-row pf-between">
          <h2 className="pf-row">
            <Map size={18} />
            Song map
          </h2>
          <button className="pf-btn" onClick={preview}>
            <Play size={13} fill="currentColor" />
            Preview source
          </button>
        </div>
        <p>
          {song.notes.length} source notes · {song.ppq} PPQ ·{' '}
          {song.meters.map((m) => m.numerator + '/' + m.denominator).join(' → ')}
        </p>
        {song.sections.map((s) => (
          <div className="pf-line" key={s.start}>
            <button
              className="pf-link"
              onClick={() => {
                choose(s.start);
                setSplit(s.start + 2);
              }}
            >
              Bars {s.start + 1}–{s.end}
            </button>
            <input
              key={s.name}
              aria-label={'Section at bar ' + (s.start + 1)}
              defaultValue={s.name}
              maxLength={35}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== s.name)
                  change({
                    ...project,
                    song: {
                      ...song,
                      sections: song.sections.map((sec) => (sec === s ? { ...sec, name } : sec)),
                    },
                  });
              }}
            />
            <button
              className="pf-link"
              disabled={s.end === song.bars}
              onClick={() => change(() => mergeSection(project, s.start))}
            >
              Merge next
            </button>
          </div>
        ))}
        <div className="pf-row pf-foot">
          Split {page.name} before bar
          <input
            aria-label="Split before bar"
            type="number"
            min={page.start + 2}
            max={page.end}
            value={split}
            onChange={(e) => setSplit(+e.target.value)}
          />
          <button
            className="pf-btn"
            disabled={split <= page.start + 1 || split > page.end}
            onClick={() => change(splitSection(project, page.start, split - 1))}
          >
            Split
          </button>
        </div>
        <p className="pf-muted">
          Splitting a section keeps its pad locks and leaves your original MIDI intact.
        </p>
      </section>
      <section className="pf-panel">
        <h2 className="pf-row">
          <Layers size={18} />
          Sound inventory
        </h2>
        {song.warnings.map((w, i) => (
          <p key={i} className="pf-warn">
            {w}
          </p>
        ))}
        <p>Check the role of each imported sound. Previews use the built-in synth.</p>
        {song.voices.map((v) => (
          <div key={v.id} className="pf-line">
            <b style={{ color: colors[v.family] }}>{v.name}</b>
            <span>
              {v.id} · {v.kind} · {song.notes.filter((n) => n.voice === v.id).length} notes
            </span>
            <select
              aria-label={v.name + ' classification'}
              value={v.role}
              onChange={(e) =>
                change({
                  ...project,
                  song: {
                    ...song,
                    voices: song.voices.map((u) =>
                      u === v ? { ...u, ...roleDetails(e.target.value as VoiceRole) } : u,
                    ),
                  },
                })
              }
            >
              {voices.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
        ))}
      </section>
    </div>
  );
}

function numberIn(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(value)));
}
export function PlanControls({
  plan,
  page,
  change,
  propose: previewProposal,
  preview,
  proposing,
}: Props & {
  propose: (next: Project) => void;
  preview: (range: Range) => void;
  proposing: boolean;
}) {
  const { project } = plan;
  const { song } = project;
  const [scope, setScope] = useState('Section');
  const [from, setFrom] = useState(page.start);
  const [to, setTo] = useState(page.end);
  const [text, setText] = useState('Simplify this drop but keep the bass live');
  const [problem, setProblem] = useState('');
  const global = scope === 'Song';
  const range = global
    ? { start: 0, end: song.bars }
    : scope === 'Section'
      ? { start: page.start, end: page.end }
      : { start: from, end: to };
  const local = settingsAt(project, range.start);
  const s = global ? project.settings : local.settings;
  const bars = Array.from({ length: range.end - range.start }, (_, i) => i + range.start);
  const locked = bars.filter((b) => settingsAt(project, b).locked).length;
  const actions = plan.pages
    .flatMap((p) => p.actions)
    .filter((a) => a.tick >= song.barTicks[range.start] && a.tick < song.barTicks[range.end]);
  const live = actions.filter((a) => a.key);
  const busiest = bars
    .map((b) => ({ b, count: live.filter((a) => barAt(song, a.tick) === b).length }))
    .sort((a, b) => b.count - a.count)[0];
  const set = (settings: Partial<Settings>) =>
    change(
      global ? { ...project, settings: { ...s, ...settings } } : editRange(project, { ...range, settings }),
    );
  const sliders = [
    ['budget', 'Active pads', 1, 64],
    ['simultaneous', 'Simultaneous actions', 1, 10],
    ['switches', 'Track changes', 0, 16],
  ] as const;
  return (
    <div className="pf-columns">
      <div className="pf-stack">
        <section className="pf-panel">
          <div className="pf-row pf-between">
            <h2 className="pf-row">
              <SlidersHorizontal size={18} />
              Performance plan
            </h2>
            <div className="pf-toggle">
              {['Song', 'Section', 'Passage'].map((k) => (
                <button
                  key={k}
                  aria-pressed={k === scope}
                  onClick={() => {
                    setScope(k);
                    setFrom(page.start);
                    setTo(page.end);
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          {scope === 'Passage' && (
            <div className="pf-row pf-foot">
              Bars
              <input
                type="number"
                aria-label="From bar"
                min={1}
                max={to}
                value={from + 1}
                onChange={(e) => setFrom(numberIn(+e.target.value - 1, 0, to - 1))}
              />
              through{' '}
              <input
                type="number"
                aria-label="Through bar"
                min={from + 1}
                max={song.bars}
                value={to}
                onChange={(e) => setTo(numberIn(+e.target.value, from + 1, song.bars))}
              />
            </div>
          )}
          <div className="pf-plan-count">
            <div>
              <small>Bars</small>
              <b>
                {range.start + 1}–{range.end}
              </b>
            </div>
            <div>
              <small>Gestures</small>
              <b>{live.length}</b>
            </div>
            <div>
              <small>Per bar</small>
              <b>{(live.length / bars.length).toFixed(1)}</b>
            </div>
            <div>
              <small>Busiest bar</small>
              <b>
                {busiest.b + 1} <small>({busiest.count} hits)</small>
              </b>
            </div>
          </div>
          <div className="pf-line">
            <span>Difficulty</span>
            <span />
            <select
              aria-label="Scoped difficulty"
              value={s.preset}
              onChange={(e) => {
                const preset = e.target.value as Settings['preset'];
                if (global) change(setPreset(project, preset));
                else set({ preset });
              }}
            >
              {presets.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="pf-line">
            <span>Drum slices</span>
            <span />
            <select
              aria-label="Slice size"
              value={s.slice}
              onChange={(e) => set({ slice: e.target.value as Settings['slice'] })}
            >
              <option value="hits">Individual hits</option>
              <option value="quarter">Quarter</option>
              <option value="half">Half</option>
              <option value="bar">Bar phrase</option>
            </select>
          </div>
          {sliders.map(([k, label, min, max]) => (
            <label className="pf-line pf-slider" key={k}>
              <span>{label}</span>
              <input
                type="range"
                aria-label={label}
                value={s[k]}
                min={min}
                max={max}
                onChange={(e) => set({ [k]: +e.target.value })}
              />
              <b>{s[k]}</b>
            </label>
          ))}
          <label className="pf-line">
            Instrument macros{' '}
            <input type="checkbox" checked={s.macros} onChange={() => set({ macros: !s.macros })} />
          </label>
          <div className="pf-row pf-foot">
            <button
              className="pf-btn"
              onClick={() =>
                change(
                  locked
                    ? clearRange(project, range, true)
                    : editRange(project, { ...range, settings: {}, locked: true }),
                )
              }
            >
              {locked ? <Unlock size={14} /> : <Lock size={14} />}
              {locked ? 'Unlock ' + locked + ' bars' : 'Lock choices'}
            </button>
            <button className="pf-link" onClick={() => change(clearRange(project, range))}>
              Clear local overrides
            </button>
            <button className="pf-link" onClick={() => preview(range)}>
              Audition
            </button>
          </div>
          <p className="pf-muted">
            Values reflect the first bar. Locked bars keep their choices. An instrument takes the live route for
            the selected bars and sends other parts to backing.
          </p>
        </section>
        <section className="pf-panel pf-handoff">
          <h2 className="pf-row">
            <Wand2 size={17} />
            Planning assistant
          </h2>
          <p>Uses local rules. Pair a difficulty with “bass live” or “drums on backing”.</p>
          <div className="pf-row">
            <input
              className="pf-fill"
              aria-label="Scoped request"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              className="pf-btn pf-primary"
              disabled={proposing}
              onClick={() => {
                try {
                  setProblem('');
                  previewProposal(propose(project, range, text));
                } catch (e) {
                  setProblem(String(e));
                }
              }}
            >
              Propose
            </button>
          </div>
          {problem && <p className="pf-warn">{problem}</p>}
          {proposing && (
            <p>
              Preview the new live roles for bars {range.start + 1}–{range.end}. Adjust any unlocked setting
              above.
            </p>
          )}
        </section>
      </div>
      <section className="pf-panel">
        <h2 className="pf-row">
          <Headphones size={18} />
          Live and backing roles
        </h2>
        {plan.pages.some((p) => p.issues.length || p.metrics.conflicts.length) && (
          <p className="pf-warn" role="status">
            Review unresolved choices in Build &amp; assets. Busy notes stay on backing.
          </p>
        )}
        <p>Protect a part to keep playing its individual hits. You’ll be asked before a part is omitted.</p>
        {song.voices.map((v) => {
          const events = actions.filter((a) => a.voice === v.id);
          const summary = [...new Set(events.map((a) => roles[a.role]))].join(' / ');
          const protectedVoice = local.protect.includes(v.id);
          return (
            <div className="pf-line pf-role" key={v.id}>
              <div>
                <b style={{ color: colors[v.family] }}>{v.name}</b>
                <p title={events[0]?.reason}>{summary || 'Rest'}</p>
              </div>
              <select
                aria-label={v.name + ' role'}
                value={s.roles[v.id] ?? ''}
                onChange={(e) => {
                  const role = e.target.value as Role;
                  if (
                    role === 'omit' &&
                    !window.confirm('Omit ' + v.name + ' from the selected performance range?')
                  )
                    return;
                  const choices = { ...s.roles, [v.id]: role };
                  if (!role) delete choices[v.id];
                  if (!global && !role) {
                    change(clearVoice(project, range, v.id, 'role'));
                  } else set({ roles: global ? choices : { [v.id]: role } });
                }}
              >
                <option value="">Automatic</option>
                {Object.entries(roles).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                className="pf-link"
                aria-pressed={protectedVoice}
                disabled={locked === bars.length}
                onClick={() =>
                  change(
                    protectedVoice
                      ? clearVoice(project, range, v.id, 'protect')
                      : editRange(project, { ...range, settings: {}, protect: [v.id] }),
                  )
                }
              >
                <ShieldCheck size={15} />
                {protectedVoice ? 'Protected' : 'Protect'}
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}

export function Assets({
  plan,
  built,
  choose,
  rebuild,
  exportAll,
  proposing,
}: Props & {
  built: Plan;
  rebuild: () => void;
  exportAll: () => void;
  proposing: boolean;
}) {
  const dirty = built.version !== plan.version;
  const { song } = plan.project;
  return (
    <div className="pf-columns">
      <section className="pf-panel">
        <div className="pf-row pf-between">
          <h2 className="pf-row">
            <Package size={18} />
            Build & assets
          </h2>
          <div className="pf-row">
            <button className="pf-btn" disabled={!dirty || proposing} onClick={rebuild}>
              Rebuild changes
            </button>
            <button className="pf-btn pf-primary" disabled={dirty || proposing} onClick={exportAll}>
              <Download size={16} />
              Export package
            </button>
          </div>
        </div>
        <p>
          {dirty ? 'Stale · rebuild to enable export' : 'Current'} · {plan.version} · Last build {built.version}
        </p>
        {plan.pages.map((p, i) => (
          <div key={p.bank} className="pf-line">
            <button className="pf-link" onClick={() => choose(p.start)}>
              {p.bank} · {p.name}
            </button>
            <span>
              {built.pages[i]?.version === p.version ? 'Current' : 'Changed'} · {p.pads.length} pads ·{' '}
              {p.issues.length + p.metrics.conflicts.length} unresolved
            </span>
            <button
              className="pf-btn"
              disabled={dirty}
              onClick={() => download(p.bank + '.svg', guide(plan, p))}
            >
              Guide
            </button>
          </div>
        ))}
        <p>
          Changing a section shows its guides and clips here. Rebuild commits the working copy. Export the ZIP
          to keep it after leaving.
        </p>
        <p>
          The ZIP includes per-bank and per-track MIDI, mappings, cue sheets and SVGs. Reopen the package or
          plan.json in the gallery.
        </p>
        <p>
          Use only backing.mid while playing. The reference includes live and backing events. Rack triggers need
          the timed clip assignments in the plan.
        </p>
        <p className="pf-warn">
          MIDI and simulated routing only. No Ableton Set, device handshake, original audio or plug-ins.
        </p>
      </section>
      <section className="pf-panel">
        <h2 className="pf-row">
          <ListMusic size={18} />
          Routes and cues
        </h2>
        <p>Banks switch automatically during playback. You can browse other sections while listening.</p>
        {plan.pages.map((p) => (
          <details key={p.bank} open={p.issues.length + p.metrics.conflicts.length > 0}>
            <summary>
              {p.name} · {p.actions.filter((a) => a.role === 'phrase').length} clips ·{' '}
              {p.actions.filter((a) => a.role === 'backing').length} backing notes
            </summary>
            {[...p.issues, ...p.metrics.conflicts].map((c, i) => (
              <p className="pf-warn" key={i}>
                Tick {c.tick} · {c.reason}
              </p>
            ))}
            {p.cues.map((c, i) => (
              <p key={i}>
                Bar {song.barTicks.indexOf(c.tick) === song.bars ? 'end' : barAt(song, c.tick) + 1} · {c.text}
              </p>
            ))}
          </details>
        ))}
      </section>
    </div>
  );
}
