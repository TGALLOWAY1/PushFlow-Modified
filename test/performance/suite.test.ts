import { expect, test } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseMidi } from 'midi-file';
import { packageFiles } from '../../src/performance/export';
import { importSong } from '../../src/performance/importSong';
import { arrange } from '../../src/performance/planner';
import { projectFor, setPreset } from '../../src/performance/project';
import { type Manifest, presets } from '../../src/performance/types';

const catalog: Manifest[] = JSON.parse(readFileSync('public/performances/catalog.json', 'utf8'));

function save(name: string, data: Uint8Array) {
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, data);
}

test.each(catalog)(
  '$title imports and builds all three arrangements',
  (hint) => {
    const path = 'public/performances/' + hint.id + '.mid';
    const song = importSong(readFileSync(path), path, hint);
    const counts: number[] = [];
    for (const preset of presets) {
      const plan = arrange(setPreset(projectFor(song), preset));
      const actions = plan.pages.flatMap((p) => p.actions);
      expect(actions.flatMap((a) => a.sources).sort((a, b) => a - b)).toEqual(song.notes.map((n) => n.id));
      expect(actions.filter((a) => a.role === 'omit')).toEqual([]);
      counts.push(actions.filter((a) => a.key).length);
      for (const p of plan.pages) {
        expect(p.pads.length).toBeLessThanOrEqual(plan.project.settings.budget);
        expect(new Set(p.pads.map((p) => p.note)).size).toBe(p.pads.length);
        expect(p.issues).toEqual([]);
        expect(p.metrics.conflicts.filter((c) => c.reason.includes('already in use'))).toEqual([]);
        expect(p.metrics.cost).toBeLessThanOrEqual(p.baseline.cost);
      }
      const files = packageFiles(plan, plan.version);
      for (const [name, bytes] of Object.entries(files)) {
        if (name.endsWith('.mid')) expect(parseMidi(bytes).header.ticksPerBeat).toBe(song.ppq);
        if (process.env.PF_SAVE_PERFORMANCES)
          save('results/performances/' + hint.id + '/' + preset + '/' + name, bytes);
      }
      if (process.env.PF_SAVE_PERFORMANCES && preset === 'Hybrid') {
        const drop = plan.pages.find((p) => p.name === 'Drop A')!;
        save('results/guides/' + hint.id + '.svg', files[drop.bank + '/guide.svg']);
      }
    }
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
  },
  30000,
);
