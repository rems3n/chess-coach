import { test, expect } from '@playwright/test';
import { Chess } from 'chess.js';
import { readFile } from 'node:fs/promises';

test('Visitor can try both captures, replay checkmate and download the annotated game', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#picture piece:not(.taken)')).toHaveCount(30);
  await expect(page.getByRole('button', { name: 'Play lesson', exact: true })).toBeVisible();
  await click('Next move');
  await expect(page.locator('.verdict')).toHaveText('Blunder');
  await click('Next move');
  await expect(page.locator('#line')).toContainText('attacks the bishop on e7');
  await click('Try the move');
  await click('Hint');
  await click('Queen');
  await expect(page.locator('#line')).toContainText('takes the queen');
  await click('Try again');
  await click('Knight');
  await click('See the trade');
  await click('Take the bishop');
  await expect(page.locator('.verdict')).toHaveText('Knight for bishop');
  await click('Full game');
  await click('Blunder');
  await expect(page.locator('#currentMove')).toHaveText('8… Ng4');
  await click('Mate in one');
  await click('Next game move');
  await expect(page.locator('#turn')).toHaveText('White wins · 1–0');
  const download = page.waitForEvent('download');
  await page.getByText('Download PGN').click();
  const game = new Chess();
  game.loadPgn(await readFile(await (await download).path(), 'utf8'), { strict: true });
  expect(game.isCheckmate()).toBe(true);
  expect(game.history()).toHaveLength(45);
  expect(game.getComments()).toHaveLength(16);
  await page.getByRole('link', { name: 'Import a game' }).click();
  await expect(page).toHaveURL(/#\/analyze$/);
  await expect(page.locator('coach-welcome')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#lesson')).toBeVisible();
  await page.getByRole('link', { name: 'Play as a guest' }).click();
  await expect(page.locator('[data-act="setup"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Phone layouts keep lesson controls and registration in reach', async ({ page }) => {
  await page.goto('/');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('#picture')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const sel of [
      '.bar .cta',
      '.bar .signin',
      '#lesson',
      '#picture',
      '.lessonbook',
      '.settingsPreview',
    ]) {
      const bounds = await page.locator(sel).boundingBox();
      expect(bounds.x, sel).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width, sel).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Watch the lesson' }).click();
  await expect(page.getByRole('button', { name: 'Pause lesson' })).toBeVisible();
  await page.getByRole('button', { name: 'Try the move' }).click();
  await page.getByRole('button', { name: 'Knight' }).click();
  await expect(page.locator('.verdict')).toHaveText('Safer capture');
  await page.locator('.bar .cta').click();
  await expect(page.locator('#authPassword')).toHaveAttribute('autocomplete', 'new-password');
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#authPassword')).toHaveAttribute('autocomplete', 'current-password');
  await page.goto('/#/home');
  await expect(page.locator('.shell')).toBeVisible();
});

test('Signup, returning member and login use the existing account system', async ({ page }) => {
  test.skip(!process.env.COACH_LOCAL_DB_TEST, 'Local disposable database only');
  const email = 'visitor' + Date.now() + '@example.test';
  const submit = async () => {
    await page.locator('#authEmail').fill(email);
    await page.locator('#authPassword').fill('testing-only-37');
    await page.locator('#accountForm .primary').click();
    await expect(page.locator('.shell')).toBeVisible();
    await expect(page).toHaveURL(/#\/home$/);
  };
  await page.goto('/');
  await page.getByRole('link', { name: 'Start training free' }).click();
  await submit();
  await page.goto('/');
  await expect(page.locator('.shell')).toBeVisible();
  await page.goto('/#/profile');
  await page.locator('[data-act="logout"]').click();
  await expect(page.locator('#authEmail')).toBeVisible();
  await page.goto('/');
  await page.locator('.bar .signin').click();
  await submit();
});

test('Guest first paint is a complete styled lesson before JS, training data or remote fonts arrive', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release;
  const delayed = new Promise((resolve) => (release = resolve));
  await page.route(/\.(js|woff2?)$|\/api\/auth\/me$|\/drills\d\.json$/, async (r) => {
    await delayed;
    await r.continue();
  });
  try {
    const response = await page.goto('/', { waitUntil: 'commit' });
    expect(await response.text()).not.toMatch(/Loading your board|Loading the lesson/);
    await expect(page.locator('#startup')).toHaveCount(0);
    await expect(page.locator('#picture')).toHaveCSS('display', 'grid');
    await expect(page.locator('#picture .tile')).toHaveCount(64);
    await expect(page.locator('#picture piece')).toHaveCount(30);
    await expect(page.locator('#picture piece').first()).toHaveCSS('background-image', /data:image\/svg/);
    await expect(page.locator('#line')).toContainText('capture on d5');
    await page.evaluate(() => document.fonts.ready);
    const board = await page.locator('#picture').boundingBox();
    expect(board.width).toBeGreaterThan(280);
    expect(board.width).toEqual(board.height);
    await page.getByRole('button', { name: 'Try the move' }).click();
    release();
    await expect(page.getByRole('button', { name: 'Knight', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#picture')).toHaveCount(1);
    expect(await page.locator('#picture').boundingBox()).toEqual(board);
  } finally {
    release();
  }
});

test('Deep links and session checks never flash the public lesson', async ({ page, context, baseURL }) => {
  await page.addInitScript(() => {
    window.sawWelcome = false;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) if (node.nodeName === 'COACH-WELCOME') window.sawWelcome = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/#/home');
  await expect(page.locator('.shell')).toBeVisible();
  expect(await page.evaluate(() => window.sawWelcome)).toBe(false);
  await context.addCookies([{ url: baseURL, name: 'cc_session', value: 'test-cookie', httpOnly: true }]);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { user: { id: 'test', email: 'return@example.test' } } }),
  );
  await page.route('**/api/account/state', (route) => route.fulfill({ json: { state: {} } }));
  await page.goto('/');
  await expect(page.locator('.shell')).toBeVisible();
  expect(await page.evaluate(() => window.sawWelcome)).toBe(false);
});
