import { readFileSync, writeFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { parseMidi } from 'midi-file';
import { test, expect } from './fixtures';
import type { Plan, Manifest } from '../../src/performance/types';

const examples: Manifest[] = JSON.parse(readFileSync('public/performances/catalog.json', 'utf8'));
const capture = process.env.PF_CAPTURE === '1';
const dir = 'results/screenshots';
test('Library to gallery, plan proposals, handoff, synchronized edits, rebuild and reopen', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/');
  await btn('Performance Gallery').click();
  await expect(page.locator('.pf-collection article')).toHaveCount(10);
  if (capture) {
    await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    await page.screenshot({ path: dir + '/gallery.png', fullPage: true });
  }
  await page.getByLabel('Import performance file').setInputFiles('public/performances/relay.mid');
  // The featured session and library card both have this name before import completes.
  await expect(page.locator('.pf-studio').getByRole('heading', { name: 'Relay', exact: true, level: 1 })).toBeVisible();
  await btn('Song map').click();
  await btn('Preview source').click();
  await expect(btn('Stop')).toBeVisible();
  await btn('Stop').click();
  await btn('Split').click();
  await expect(page.locator('.pf-sections button')).toHaveCount(9);
  await btn('Undo').click();
  await expect(page.locator('.pf-sections button')).toHaveCount(8);

  await btn('Plan').click();
  await btn('Propose').click();
  await expect(page.getByLabel('Scoped difficulty')).toHaveValue('Simple');
  await expect(page.getByLabel('Motor role')).toHaveValue('pad');
  await btn('Audition').click();
  await btn('Stop').click();
  await btn('Apply proposal').click();
  await btn('Undo').click();
  await btn('Workspace').click();
  await btn('Practice riff →').click();
  await expect(page.getByText(/Configured 2400/)).toBeVisible();
  if (capture) await page.screenshot({ path: dir + '/relay-instrument.png', fullPage: true });
  await page.getByLabel('Practice tempo').selectOption('0.75');
  await btn('Loop').click();
  await btn('Play along').click();
  await expect(page.getByText('Backing only')).toBeVisible();
  await expect(page.getByText(/Count [1-4]/)).toBeVisible();
  await page.locator('.pf-sections button').filter({ hasText: 'Drop B' }).click();
  await expect(btn('Follow active B04')).toBeVisible();
  await btn('Stop').click();

  await btn('Workspace').click();
  await page.locator('.pf-sections button').filter({ hasText: 'Drop A' }).click();
  await btn('Simple').click();
  await expect(page.locator('.pf-grid [data-key]')).toHaveCount(3);
  await btn('Hybrid').click();
  const pad = (key: string) => page.locator(`.pf-grid [data-key="${key}"]`);
  const kick = pad('pad/kick'),
    snare = pad('pad/snare');
  const initial = await kick.getAttribute('data-note');
  const final = await snare.getAttribute('data-note');
  await page.locator('.pf-hit[data-key="pad/snare"]').first().click();
  await expect(snare).toHaveClass(/is-selected/);
  await kick.click();
  await expect(page.locator('.pf-hit.focused').first()).toHaveAttribute('data-key', 'pad/kick');
  await kick.dragTo(snare);
  await expect(kick).toHaveAttribute('data-note', final!);
  await expect(snare).toHaveAttribute('data-note', initial!);
  await kick.dblclick();
  await page.getByLabel('Pad name').fill('Ground');
  await page.getByLabel('Pad name').press('Enter');
  await btn('Lock position').click();
  await btn('Build & assets').click();
  await expect(btn('Export package')).toBeDisabled();
  await btn('Rebuild changes').click();
  await expect(btn('Export package')).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Export package').click()]);
  const bytes = readFileSync(await dl.path());
  const files = unzipSync(bytes);
  const plan: Plan = JSON.parse(strFromU8(files['plan.json']));
  const drop = plan.pages.find((p) => p.name === 'Drop A')!;
  const k = drop.pads.find((p) => p.voice === 'kick')!;
  expect(k).toMatchObject({ name: 'Ground', note: Number(final), locked: true });
  const guide = strFromU8(files[drop.bank + '/guide.svg']);
  expect(guide).toContain('Ground');
  expect(guide).toContain(plan.version);
  const midi = parseMidi(files[drop.bank + '/tracks/kick.mid']);
  const notes = midi.tracks
    .flat()
    .filter((e) => e.type === 'noteOn')
    .map((e) => e.noteNumber);
  expect(notes).toContain(Number(final));
  expect(notes).not.toContain(Number(initial));
  await page.locator('button.pf-brand').click();
  await page
    .getByLabel('Import performance file')
    .setInputFiles({ name: 'performance.zip', mimeType: 'application/zip', buffer: bytes });
  await expect(kick).toContainText('Ground');
  await expect(page.getByText('Built · ' + plan.version)).toBeVisible();
  expect(errors).toEqual([]);
});

test('All ten scores and all three complexity settings render their actual assignments', async ({ page }) => {
  test.setTimeout(150000);
  const evidence = [];
  for (const hint of examples) {
    await page.goto('/performances/' + hint.id);
    await expect(page.locator('.pf-grid button')).toHaveCount(64);
    await expect(page.locator('.pf-sections button')).toHaveCount(hint.sections.length);
    for (const preset of ['Hybrid', 'Simple', 'Expressive']) {
      await page.getByRole('button', { name: preset, exact: true }).click();
      await expect(page.locator('.pf-midi')).toBeVisible();
      await expect(page.locator('.pf-hit').first()).toBeVisible();
      await expect(page.locator('.pf-grid button[data-key]').first()).toBeVisible();
      if (!capture) continue;
      const saved: Plan = JSON.parse(
        readFileSync('results/performances/' + hint.id + '/' + preset + '/plan.json', 'utf8'),
      );
      const rebuild = page.locator('.pf-top button').filter({ hasText: 'Rebuild' });
      if (await rebuild.count()) await rebuild.click();
      await expect(page.getByText('Built · ' + saved.version)).toBeVisible();
      const drop = saved.pages.find((p) => p.name === 'Drop A')!;
      const pads = await page.locator('.pf-grid button[data-key]').evaluateAll((nodes) =>
        nodes.map((b) => ({
          note: b.getAttribute('data-note'),
          key: b.getAttribute('data-key'),
          label: b.textContent,
        })),
      );
      expect(pads).toHaveLength(drop.pads.length);
      for (const p of drop.pads) {
        const cell = pads.find((c) => Number(c.note) === p.note)!;
        expect(cell.key).toBe(p.key);
        expect(cell.label).toContain(p.finger);
        expect(cell.label).toContain(p.name);
      }
      evidence.push({ song: hint.id, preset, version: saved.version, pads: pads.length });
      if (preset === 'Hybrid') await page.screenshot({ path: dir + '/' + hint.id + '.png', fullPage: true });
    }
  }
  if (capture) writeFileSync(dir + '/browser.json', JSON.stringify(evidence, null, 2));
});
