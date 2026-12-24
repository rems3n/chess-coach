import { test, expect } from '@playwright/test';
import { Chess } from 'chess.js';
const act = (p, a) =>
  p
    .locator('[data-act="' + a + '"]:visible')
    .first()
    .click();
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('coach3:guest')));
const move = async (p, m) => {
  await act(p, 'notation');
  await p.locator('#notationForm input').fill(m);
  await p.locator('#notationForm button').click();
};
const shot = async (page, name) => {
  if (process.env.STUDY_PREVIEW)
    await page.screenshot({ path: process.env.STUDY_PREVIEW + '/' + name + '.png' });
};
test('A plan and a Black opening survive a detour, reload and independent study', async ({ page }) => {
  await page.goto('/#/plan');
  await act(page, 'applyPreset');
  await act(page, 'go:train');
  await expect(page.getByText('Next milestone 1,600')).toBeVisible();
  await shot(page, 'plan');
  await act(page, 'today');
  await act(page, 'hint');
  const id = (await state(page)).session.id;
  await act(page, 'go:train');
  await page.getByRole('link', { name: 'Openings' }).click();
  await page.selectOption('#openSide', 'black');
  await expect(page.getByText('Italian Game')).toHaveCount(0);
  await shot(page, 'openings');
  await act(page, 'course:sicilian:learn');
  await expect(page.locator('#opening-board')).toHaveClass(/orientation-black/);
  await move(page, 'c5');
  await expect(page.getByRole('log')).toContainText('Nf3');
  await page.reload();
  await expect(page.getByRole('log')).toContainText('Play d6');
  await act(page, 'go:train');
  await act(page, 'resume:mix');
  await expect(page.getByRole('log')).toContainText('Hint 1');
  expect((await state(page)).session.id).toBe(id);
  await act(page, 'go:home');
  await act(page, 'resume:course-sicilian');
  for (const m of ['d6', 'cxd4', 'Nf6', 'a6']) await move(page, m);
  await expect(page.getByRole('log')).toContainText('Well played');
  await act(page, 'next');
  await act(page, 'go:progress');
  await expect(page.getByText('1 of 10 practiced · 0 recalled without help')).toBeVisible();
});
test('Choose an ending without games, test recall and solve only rook endings', async ({ page }) => {
  await page.goto('/#/home');
  await act(page, 'go:endgames');
  await act(page, 'course:rook-mate:recall');
  await expect(page.getByRole('log')).not.toContainText('Ra8');
  await move(page, 'Ra8');
  await expect(page.getByRole('log')).toContainText('Well played');
  await act(page, 'next');
  expect((await state(page)).studies['rook-mate'].recall).toBe(true);
  await act(page, 'go:endgames');
  await act(page, 'theme:rookEndgame');
  const q = (await state(page)).session;
  expect(q.items.length).toBe(6);
  expect(q.items.every((p) => p.theme === 'rookEndgame')).toBe(true);
});
test('A miss, follow-up, solution, and retry stay in the same puzzle conversation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/compare', (r) =>
    r.fulfill({
      json: { decision: { practical: { reasonable: false } }, explanation: 'Watch the counterattack.' },
    }),
  );
  let submitted;
  await page.route('**/api/coach', (r) => {
    submitted = r.request().postDataJSON();
    return r.fulfill({ json: { coach: { message: 'Compare the forcing moves.' } } });
  });
  await page.goto('/#/tactics');
  await act(page, 'theme:fork');
  const p = (await state(page)).session.items[0];
  const m = new Chess(p.fen).moves({ verbose: true }).find((m) => m.lan !== p.line[0]);
  await move(page, m.lan);
  const log = page.getByRole('log');
  await expect(log).toContainText(m.san);
  await expect(log).toContainText('Watch the counterattack.');
  await expect(page.locator('.drillChat .cue')).toHaveCount(0);
  await expect(log.locator('.coach').last()).toBeInViewport({ ratio: 0.95 });
  await expect(page.locator('#coachInput')).toBeInViewport({ ratio: 0.98 });
  expect((await page.locator('#coachInput').boundingBox()).y + 44).toBeLessThan(
    (await page.locator('.mobile').boundingBox()).y,
  );
  await shot(page, 'miss');
  await page.fill('#coachInput', 'Why?');
  await page.locator('#coachInput').press('Enter');
  await expect(log).toContainText('Compare the forcing moves.');
  expect(submitted.lastDecisionContext.moveUci).toBe(m.lan);
  await act(page, 'solution');
  await expect(log).toContainText('From the starting position');
  await act(page, 'retryDrill');
  await page.reload();
  await expect(log).toContainText('Watch the counterattack.');
  for (let i = 0; i < p.line.length; i += 2) await move(page, p.line[i]);
  await expect(log).toContainText('Well played');
  expect((await state(page)).attempts).toHaveLength(1);
  await act(page, 'next');
  await expect(log).not.toContainText('Watch the counterattack.');
});
test('All five training sections fit small and large phones and show a current location', async ({
  page,
}) => {
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/train');
    for (const section of ['My plan', 'Openings', 'Endgames', 'Puzzles', 'Lessons']) {
      const a = page.getByRole('link', { name: section, exact: true });
      await a.click();
      await expect(a).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.mobile [aria-current]')).toHaveText('Train');
      expect(await page.evaluate(() => document.documentElement.scrollWidth), section).toBeLessThanOrEqual(
        width,
      );
      if (width === 390) await shot(page, 'mobile-' + section);
    }
  }
});
test('Stockfish explains the a5 miss in chat, including the attacked rook', async ({ page }) => {
  test.skip(!process.env.STOCKFISH_PATH, 'Requires local Stockfish');
  await page.addInitScript(() => localStorage.setItem('coach3:guest', JSON.stringify({ rapid: 1440 })));
  await page.goto('/#/train');
  await act(page, 'today');
  await move(page, 'a5');
  await expect(page.getByRole('log')).toContainText('Qxc6+', { timeout: 20000 });
  await expect(page.getByRole('log')).toContainText('rook on a8');
  await shot(page, 'real-miss');
  await page.fill('#coachInput', 'Why?');
  await page.locator('#coachInput').press('Enter');
  await expect(page.locator('.feed .coach').last()).toContainText('a5', { timeout: 20000 });
});

test('A returning account can resume both its plan and its own opening from a second device', async ({
  page,
  browser,
}) => {
  test.skip(!process.env.COACH_LOCAL_DB_TEST, 'Local disposable database only');
  const email = 'study' + Date.now() + '@example.test';
  const login = async (p, create) => {
    await p.goto('/#/profile');
    await p.fill('#authEmail', email);
    await p.fill('#authPassword', 'test-study-account');
    await p.click(create ? '#accountForm [value=register]' : '#accountForm .primary');
    await expect(p.locator('[data-act="logout"]')).toBeVisible();
  };
  await login(page, true);
  await act(page, 'go:train');
  await act(page, 'today');
  await act(page, 'hint');
  await act(page, 'go:train');
  await page.getByRole('link', { name: 'Openings' }).click();
  await act(page, 'course:italian:learn');
  await move(page, 'e4');
  await act(page, 'go:profile');
  await act(page, 'sync');
  await expect(page.locator('#toast')).toContainText('Progress synced');
  const second = await browser.newPage();
  try {
    await login(second, false);
    await act(second, 'go:train');
    await act(second, 'resume:mix');
    await expect(second.getByRole('log')).toContainText('Hint 1');
    await act(second, 'go:train');
    await act(second, 'resume:course-italian');
    await expect(second.getByRole('log')).toContainText('Play Nf3');
  } finally {
    await second.close();
  }
});

test('An existing missed puzzle moves its explanation and old chat into one log', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'coach3:guest',
      JSON.stringify({
        rapid: 1440,
        threads: { 'old:0': [{ role: 'user', text: 'Is my rook safe?' }] },
        session: {
          id: 'legacy',
          attemptId: 'old',
          i: 0,
          opening: false,
          filter: 'mix',
          track: 'rapid',
          topic: 'defense',
          scores: [],
          step: 0,
          hints: 0,
          path: [],
          result: 'miss',
          feedback: 'a5 moves the pawn. After a5, Qxc6+ takes the knight.',
          items: [
            {
              id: 'lc:02FSn',
              topic: 'defense',
              theme: 'trappedPiece',
              difficulty: 1440,
              fen: 'r2qk2r/1Qp3p1/p1nbbn1p/3p1p2/3P4/P1N1PN1P/1PPB1P2/R3KB1R b KQkq - 0 13',
              line: ['c6a5', 'b7a8', 'd8a8'],
            },
          ],
        },
      }),
    );
  });
  await page.goto('/#/train');
  await act(page, 'resume:mix');
  await expect(page.getByRole('log')).toContainText('Is my rook safe?');
  await expect(page.getByRole('log')).toContainText('Qxc6+');
  await act(page, 'retryDrill');
  await expect(page.getByRole('log')).toContainText('Qxc6+');
});
