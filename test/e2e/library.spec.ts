/**
 * Library screenshot baseline (roadmap P0 "Deterministic fonts and screenshots").
 * Baselines are generated in CI by update-snapshots.yml, never locally.
 */

import { test, expect, FIXED_NOW } from './fixtures';

test('empty Library matches its screenshot with remote fonts blocked', async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeVisible();
  // The project controls render before the asynchronous song catalog and cover art.
  await expect(page.getByRole('heading', { name: 'Songs to try' })).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode()));
  });
  await expect(page).toHaveScreenshot('library-empty.png', { fullPage: true });
});
