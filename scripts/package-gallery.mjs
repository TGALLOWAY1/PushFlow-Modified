// Build a single portable copy of the same React gallery. No server, model or
// network access is needed after this step. Verify the saved bytes in an offline Chromium context.
import { build } from 'vite';
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = 'public/performances/';
const catalog = JSON.parse(readFileSync(root + 'catalog.json', 'utf8'));
const sources = {};
for (const file of ['catalog.json', ...catalog.map((song) => song.id + '.mid')]) {
  const mime = file.endsWith('.mid') ? 'audio/midi' : 'application/json';
  sources[file] = 'data:' + mime + ';base64,' + readFileSync(root + file).toString('base64');
}
const { output } = await build({
  base: './',
  define: { SOURCES: JSON.stringify(sources) },
  build: {
    write: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    copyPublicDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'scripts/performance-offline.tsx',
      output: { inlineDynamicImports: true, format: 'iife' },
    },
  },
});
const js = output.find((o) => o.type === 'chunk').code.replaceAll('</script', '<\\/script');
const css = output
  .find((o) => o.fileName.endsWith('.css'))
  .source.replace(
    /url\((?:["']?)[^()]*?fonts\/([\w.-]+\.woff2)["']?\)/g,
    (_, name) => 'url(data:font/woff2;base64,' + readFileSync('public/fonts/' + name).toString('base64') + ')',
  );
const file = resolve('results/PushFlow.html');
writeFileSync(
  file,
  `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PushFlow · Performance Gallery</title>
<style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`,
);

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.setContent(readFileSync(file, 'utf8'));
  assert.deepEqual(errors, []);
  await page.waitForSelector('article');
  assert.equal(await page.locator('article').count(), 10);
  await page.waitForFunction(
    () =>
      document.images.length === 11 &&
      Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
  );
  await page.getByRole('link', { name: 'Start practice' }).click();
  await page.waitForSelector('.pt-strike');
  await page.getByRole('button', { name: 'Back to Performance Gallery' }).click();
  await page.locator('article a').first().click();
  await page.waitForSelector('.pf-grid');
  assert.equal(await page.locator('.pf-pad').count(), 64);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('Export ZIP').click()]);
  assert.equal(await download.failure(), null);
  for (const { id } of catalog) {
    const svg = resolve('results/guides/' + id + '.svg');
    await page.setContent('<style>body{margin:0}</style>' + readFileSync(svg, 'utf8'));
    await page.locator('svg').screenshot({ path: svg.replace('.svg', '.png') });
  }
  assert.deepEqual(errors, []);
  console.log('Offline file passed. Ten layout PNGs rendered from their SVGs.');
} finally {
  await browser.close();
}
