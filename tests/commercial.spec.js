import { test, expect } from '@playwright/test';
import { Chess } from 'chess.js';
const act = (p, name) =>
  p
    .locator('[data-act="' + name + '"]')
    .first()
    .click();
const pgn =
  '[White "student"]\n[Black "opponent"]\n[TimeControl "600"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:09:45]} e5 2. g4 Qh4# 0-1';
const game = {
  id: 'cc-game',
  timeClass: 'rapid',
  pgn,
  opponent: 'opponent',
  color: 'white',
  result: 'loss',
  timeControl: '600',
  rated: true,
  endTime: 1700000000,
};
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
test('Username to first decision with legal prediction and no registration', async ({ page }) => {
  const b = new Chess();
  b.move('f3');
  b.move('e5');
  await page.route('**/api/v1/diagnostic', (r) =>
    r.fulfill({
      json: {
        games: [game],
        stats: {},
        track: 'rapid',
        sample: { id: game.id, ply: 3, fen: b.fen(), move: 'g2g4', san: 'g4', review: true },
      },
    }),
  );
  await page.goto('/');
  await page.getByPlaceholder('Chess.com username').fill('student');
  await page.getByText('Analyze for free').click();
  await act(page, 'sampleLesson');
  await page.locator('#intention').fill('Make room');
  const pos = await page.locator('#decisionBoard').boundingBox();
  for (const [x, y] of [
    [3, 0],
    [7, 4],
  ])
    await page.touchscreen.tap(pos.x + (pos.width * (x + 0.5)) / 8, pos.y + (pos.height * (y + 0.5)) / 8);
  await expect(page.getByText('You saw the reply.')).toBeVisible({ timeout: 20000 });
  await page.locator('#whyDecision').selectOption('defense');
  await act(page, 'lineShow:actual');
  await act(page, 'lineStep:1');
  await act(page, 'go:signup');
  await expect(page.locator('#merge')).toBeChecked();
});
test('A queued account review finishes without the page and the result starts a simulation', async ({
  page,
  context,
}) => {
  test.skip(!process.env.COACH_LOCAL_DB_TEST, 'Requires an isolated local database');
  test.setTimeout(85000);
  const req = context.request;
  const email = 'queue' + Date.now() + '@example.test';
  const password = 'test-hello-987';
  const reg = await req.post('/api/auth/register', { data: { email, password } });
  expect(reg.ok()).toBeTruthy();
  const { user } = await reg.json();
  const state = {
    games: [game],
    pending: [game.id],
    attempts: [],
    track: 'rapid',
    notes: {},
    settings: {},
    goal: 1800,
  };
  const data = { userId: user.id, state, revision: '0' };
  expect((await req.put('/api/account/state', { data })).status()).toBe(200);
  expect((await req.put('/api/account/state', { data })).status()).toBe(409);
  await page.close();
  let done;
  await expect
    .poll(
      async () => {
        done = (await (await req.get('/api/v1/jobs')).json()).jobs[0];
        return done?.analysis?.complete;
      },
      { timeout: 50000 },
    )
    .toBe(true);
  expect(done.analysis.moves[1].clockBefore).toBe(585);
  expect(done.analysis.moves[1].classification).toBe('blunder');
  const plan = await (await req.get('/api/v1/program')).json();
  expect(plan.track).toBe('rapid');
  expect(plan.evidence.some((x) => x.bad === 1)).toBe(true);
  const sim = await (await req.post('/api/v1/simulation', { data: {} })).json();
  expect(sim.scenario.gameId).toBe(game.id);
  const p = await context.newPage();
  await p.goto('/#/analyze');
  await expect(p.getByText('Reviewed · 2/2')).toBeVisible();
  await p.goto('/#/train');
  await act(p, 'simulate');
  await expect(p.locator('#simClock')).toBeVisible();
  const pos = await p.locator('#simBoard').boundingBox();
  for (const [x, y] of [
    [5, 6],
    [5, 5],
    [6, 6],
    [6, 4],
  ]) {
    await p.touchscreen.tap(pos.x + (pos.width * (x + 0.5)) / 8, pos.y + (pos.height * (y + 0.5)) / 8);
    if (y === 5) await p.waitForTimeout(300);
  }
  await expect(p.getByText(/moves held up/)).toBeVisible({ timeout: 23000 });
  await p.goto('/#/progress');
  await expect(p.getByText('Weekly coaching report')).toBeVisible();
  const backup = await (await req.get('/api/v1/export')).json();
  expect(JSON.stringify(backup)).not.toContain('password_hash');
  expect((await req.post('/api/v1/checkout', { data: { plan: 'monthly' } })).status()).toBe(403);
  expect((await req.post('/api/v1/delete', { data: { password } })).ok()).toBeTruthy();
  expect((await req.get('/api/v1/jobs')).status()).toBe(401);
});
test('No horizontal overflow on new phone views and timer expiry is final', async ({ page }) => {
  const sim = {
    remaining: 1,
    anchor: Date.now(),
    topic: 'opening',
    track: 'rapid',
    offset: 0,
    start: new Chess().fen(),
    limit: 4,
    moves: [],
    script: [],
  };
  await page.addInitScript((s) => localStorage.setItem('coach3:guest', JSON.stringify({ sim: s })), sim);
  await page.goto('/#/simulator');
  await expect(page.getByText(/Time expired/)).toBeVisible();
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    for (const route of ['simulator', 'progress', 'plans', 'terms', 'profile']) {
      await page.goto('/#/' + route);
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(
        width,
      );
    }
  }
});
