/**
 * Regenerates the README screenshots in docs/screenshots/readme/.
 *
 * Usage:  node scripts/take-screenshots.mjs
 *
 * Starts its own Vite server (or uses URL if set) and opens the gallery and
 * TEST MIDI 1 demo at 1600×1000. Capture the live UI for both workflows.
 *   performance-gallery.png    the ten songs and featured session
 *   rehearsal.png              Relay's first drop with keyboard labels
 *   performance-workspace.png  the pads and matching performance MIDI
 *   instrument-handoff.png     the Pulse riff over automatic drum backing
 *   editor-workspace.png       the workspace after "Suggest a starting layout"
 *   performance-route.png      the song on the Performance Route
 *   generated-layouts.png      candidate A, inspected read-only after Generate
 *   project-library.png        the Library with the demo project
 *
 * PW_CHROMIUM points at a Chromium binary if Playwright's bundled browser isn't
 * installed (in a cloud session: /opt/pw-browsers/chromium). PORT sets the dev
 * server's port (default 5190; the e2e suite uses 5199 and reuses whatever
 * listens there, so the two must not share a port).
 */

import { chromium } from 'playwright';
import { spawn } from 'child_process';
import { mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'docs/screenshots/readme');
const PORT = process.env.PORT || '5190';
const URL = process.env.URL || `http://localhost:${PORT}/`;

async function waitForServer(url, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not ready yet
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`Dev server did not answer at ${url} within ${timeoutMs} ms`);
}

async function screenshot(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode()));
  });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: resolve(OUT_DIR, `${name}.png`), fullPage: true, animations: 'disabled' });
  console.log(`  ✓ docs/screenshots/readme/${name}.png`);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  // Run Vite's own binary, not `npm run dev`: killing npm leaves Vite running.
  const server = process.env.URL ? null : spawn(
    process.execPath,
    [resolve(ROOT, 'node_modules/vite/bin/vite.js'), '--port', PORT, '--strictPort'],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, BROWSER: 'none' } },
  );

  try {
    await waitForServer(URL);
    const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    page.on('dialog', dialog => dialog.accept());
    await page.route(/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    const button = name => page.getByRole('button', { name, exact: true });

    console.log('Opening the Performance Gallery…');
    await page.goto(URL);
    await button('Performance Gallery').click();
    await page.getByRole('link', { name: 'Open Relay' }).waitFor();
    await screenshot(page, 'performance-gallery');

    await page.getByRole('link', { name: 'Start practice' }).click();
    await page.getByLabel('Practice tempo').selectOption('0.75');
    await button('Loop').click();
    await button('Keyboard').click();
    await page.locator('.pt-names kbd').first().waitFor();
    await screenshot(page, 'rehearsal');

    await button('Keyboard').click();
    await button('Workspace').click();
    await page.locator('.pf-midi').waitFor();
    await screenshot(page, 'performance-workspace');

    await button('Practice riff →').click();
    await page.getByRole('heading', { name: /Pulse/ }).waitFor();
    await screenshot(page, 'instrument-handoff');

    console.log('Opening the demo project…');
    await page.goto(URL, { waitUntil: 'networkidle' });
    await button('Open demo project').click();
    await page.waitForURL('**/project/**', { timeout: 30_000 });

    console.log('Suggesting a starting layout…');
    await page.getByRole('button', { name: 'Suggest a starting layout' }).click({ timeout: 30_000 });
    await page.getByTestId('save-status').and(page.locator('[data-save-status="saved"]')).waitFor({ timeout: 30_000 });
    await page.getByTestId('analysis-numbers').waitFor();
    await page.getByTestId('toast').first().waitFor({ state: 'hidden' });
    await screenshot(page, 'editor-workspace');

    console.log('Generating candidates…');
    await page.getByRole('button', { name: /^Generate( layouts from scratch)?$/ }).click();
    // After Generate the grid shows candidate A read-only (decision Q4).
    await page.getByTestId('state-bar').and(page.locator('[data-read-only="true"]')).waitFor({ timeout: 300_000 });
    await page.waitForTimeout(1500);
    await screenshot(page, 'generated-layouts');

    await page.getByTestId('toolbar-route').click();
    await page.getByTestId('route-lane').first().waitFor();
    await screenshot(page, 'performance-route');

    console.log('Back to the Library…');
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.getByTestId('project-continue').waitFor();
    await screenshot(page, 'project-library');

    await browser.close();
  } finally {
    server?.kill('SIGTERM');
  }
}

main().catch(err => {
  console.error('Screenshot script failed:', err);
  process.exit(1);
});
