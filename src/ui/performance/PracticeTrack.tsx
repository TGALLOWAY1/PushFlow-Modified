import type { Action, Page, Song } from '../../performance/types';
import { colors } from '../../performance/guide';
import { barAt } from '../../performance/timing';

interface Props {
  shortcuts: Map<number, string>;
  song: Song;
  page: Page;
  tick: number;
  route?: string;
  actions: Action[];
  onSelect: (a: Action) => void;
}

// A fixed strike line and a scrolling eight-quarter-note window. Each row is
// a physical target. A longer block denotes a held key, never a sample tail.
export function PracticeTrack({ shortcuts, song, page, tick, route, actions, onSelect }: Props) {
  const targets = page.pads.filter((p) =>
    route ? p.role === 'instrument' && p.voice === route : p.role !== 'instrument',
  );
  const rows = targets.sort((a, b) => (a.pitch ?? a.note) - (b.pitch ?? b.note));
  const span = song.ppq * 8;
  const start = tick - song.ppq,
    end = start + span;
  const left = (t: number) => (100 * (t - start)) / span + '%';
  const { barTicks } = song;
  const beats = [];
  for (let b = Math.max(page.start, barAt(song, start)); b < page.end && barTicks[b] < end; b++) {
    const meter = [...song.meters].reverse().find((m) => m.tick <= barTicks[b]);
    const count = meter?.numerator ?? 4;
    for (let i = 0; i < count; i++) {
      const t = barTicks[b] + (i * (barTicks[b + 1] - barTicks[b])) / count;
      if (t >= start && t < end) beats.push({ t, bar: b + 1, beat: i + 1 });
    }
  }
  const visible = actions.filter((a) => a.tick < end && a.tick + (a.held ? a.duration : song.ppq / 2) > start);
  const first = actions.find((a) => a.tick >= tick);
  const next = first ? actions.filter((a) => a.tick === first.tick) : [];
  return (
    <section className="pt" aria-label="Live practice guide">
      <div className="pt-next">
        <strong>Up next</strong>
        {next.length ? (
          next.map((a) => {
            const pad = page.pads.find((p) => p.key === a.key);
            if (!pad) return <span key={a.id}>Unassigned · {a.voice}</span>;
            return (
              <button key={a.id} onClick={() => onSelect(a)}>
                <i style={{ background: colors[pad.family] }} />
                {pad.name} <b>{a.finger}</b>
              </button>
            );
          })
        ) : (
          <span>Rest until the next section</span>
        )}
        {next.length > 1 && <span>Play together</span>}
      </div>
      {rows.length ? (
        <div className="pt-viewport">
          <div className="pt-names">
            <div>PAD</div>
            {rows.map((p) => (
              <div key={p.key}>
                <i style={{ background: colors[p.family] }} />
                <span>{p.name}</span>
                {shortcuts.has(p.note) && <kbd>{shortcuts.get(p.note)}</kbd>}
              </div>
            ))}
          </div>
          <div className="pt-strip">
            {beats.map(({ t, bar, beat }) => (
              <span key={t} className={beat === 1 ? 'pt-downbeat' : ''} style={{ left: left(t) }}>
                {beat === 1 ? bar : beat}
              </span>
            ))}
            <div />
            {rows.map((p) => (
              <div key={p.key} className="pt-lane">
                {visible
                  .filter((a) => a.key === p.key)
                  .map((a) => {
                    const active = a.tick <= tick && tick < a.tick + (a.held ? a.duration : song.ppq / 4);
                    return (
                      <button
                        key={a.id}
                        aria-label={p.name + ' ' + a.finger + ' tick ' + a.tick}
                        onClick={() => onSelect(a)}
                        className={active ? 'pt-now' : a.tick < tick ? 'pt-past' : ''}
                        style={{
                          left: left(a.tick),
                          width: a.held ? (100 * a.duration) / span + '%' : undefined,
                          background: colors[p.family],
                        }}
                      >
                        {a.finger}
                      </button>
                    );
                  })}
              </div>
            ))}
            <div className="pt-strike" />
          </div>
        </div>
      ) : (
        <p className="pf-muted">Listen to the backing. No pad hits in this section.</p>
      )}
      <p className="pt-hint">
        {shortcuts.size ? 'Press the marked keys' : 'Tap the pads'} as notes reach the yellow line. Hold long
        notes to the end.
      </p>
    </section>
  );
}
