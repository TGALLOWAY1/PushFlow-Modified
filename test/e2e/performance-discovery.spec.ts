import { test, expect } from './fixtures';

test('Browse by skill, listen, switch views and play a chord from the computer keyboard', async ({ page }) => {
  test.setTimeout(70000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  if (process.env.PF_CAPTURE === '1') {
    await page.goto('/');
    await expect(page.locator('.pd-library')).toBeVisible();
    await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
    await page.screenshot({ path: 'results/screenshots/library.png', fullPage: true });
  }
  await page.goto('/performances');
  await expect(page.locator('.pd-song')).toHaveCount(10);
  await button('Practice guide').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await button('List view').click();
  await page.getByLabel('Filter by skill').selectOption('Handoffs');
  await expect(page.locator('.pd-list article')).toHaveCount(5);
  await page.getByLabel('Search songs').fill('RATchET');
  await expect(page.getByText('No matching songs')).toBeVisible();
  await button('Clear filters').click();
  await button('Grid view').click();
  await button('Preview Low Lantern').click();
  await expect(button('Stop preview of Low Lantern')).toBeVisible();
  await button('Preview Ratchet').click();
  await expect(button('Preview Low Lantern')).toBeVisible();
  await expect(button('Stop preview of Ratchet')).toBeVisible();
  await page.getByRole('link', { name: 'Start practice' }).click();
  await expect(button('Rehearsal')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.pt-now')).toHaveCount(3);
  const positions = await page
    .locator('.pt-now,.pt-strike')
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().left));
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);
  await button('Keyboard').click();
  if (process.env.PF_CAPTURE === '1') {
    await page.screenshot({ path: 'results/screenshots/rehearsal.png', fullPage: true });
  }
  const keys = await page
    .locator('.pf-pad[aria-keyshortcuts]')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-keyshortcuts')!.toLowerCase()));
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys.length).toBeGreaterThan(2);
  await page.keyboard.down(keys[0]);
  await page.keyboard.down(keys[1]);
  await expect(page.locator('.is-played')).toHaveCount(2);
  await page.keyboard.up(keys[1]);
  await page.keyboard.up(keys[0]);
  await expect(page.locator('.is-played')).toHaveCount(0);
  await button('All MIDI').click();
  await expect(page.locator('.pf-midi')).toBeVisible();
  await button('Live guide').click();
  await page.getByLabel('Count in').uncheck();
  await button('Play along').click();
  await expect(page.locator('.pf-beats strong')).toHaveText('Bar 26');
  await button('Stop').click();
  await button('Practice riff →').click();
  await expect(page.locator('.pt-names')).toContainText('B3');
  await expect(page.locator('.pt-names')).not.toContainText('Kick');
  await button('Keyboard').click();
  await expect(page.locator('.pf-pad[aria-keyshortcuts]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Narrow screens keep the selected section in view without page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto('/performances');
  await expect(page.locator('.pd-song')).toHaveCount(10);
  await fits();
  await page.getByRole('link', { name: 'Start practice' }).click();
  await expect(page.locator('.pf-sections [aria-pressed=true]')).toBeInViewport({ ratio: 0.98 });
  await fits();
  for (const name of ['Workspace', 'Song map', 'Plan', 'Build & assets']) {
    await page.getByRole('button', { name, exact: true }).click();
    await fits();
  }
});
