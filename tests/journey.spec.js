import { test, expect } from '@playwright/test';
import { Chess } from 'chess.js';
const doAct = (page, name) =>
  page
    .locator('[data-act="' + name + '"]:visible')
    .first()
    .click();
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('coach3:guest')));
async function notation(page, move) {
  await doAct(page, 'notation');
  await page.locator('#notationForm input').fill(move);
  await page.locator('#notationForm button').click();
}
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
test('Timed match as Black, tap-to-move, reload and PGN review', async ({ page }) => {
  let replies = 0;
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: replies++ ? 'g1f3' : 'e2e4' } }));
  await page.route('**/api/analyze-game', (r) =>
    r.fulfill({
      json: { version: 3, playerColor: 'black', moves: [], complete: true, analyzedMoves: 1, total: 1 },
    }),
  );
  await page.goto('/#/play');
  await doAct(page, 'setup');
  await page.selectOption('#type', 'match');
  await page.selectOption('#color', 'b');
  await page.getByRole('radio', { name: '10+5', exact: true }).check();
  await page.click('#setup button');
  await expect(page.locator('.status')).toContainText('Your move');
  await expect(page.locator('#coachInput')).toHaveCount(0);
  await expect(page.locator('#involvement')).toHaveCount(0);
  const board = page.locator('#play-board cg-board');
  const { width } = await board.boundingBox();
  for (const i of [6, 4]) await board.tap({ position: { x: (width * 3.5) / 8, y: (width * (i + 0.5)) / 8 } });
  await expect.poll(async () => (await state(page)).live.moves.length).toBe(3);
  await page.reload();
  await expect(page.locator('.status')).toContainText('Your move');
  const g = (await state(page)).live;
  expect(g.moves).toEqual(['e2e4', 'e7e5', 'g1f3']);
  expect(replies).toBe(2);
  expect(g.time.b).toBeGreaterThan(600000);
  await doAct(page, 'gameMenu');
  await doAct(page, 'resign');
  const record = (await state(page)).games[0];
  expect(record.assisted).toBe(false);
  expect(record.color).toBe('black');
  expect(record.pgn).toContain('[%clk');
  const chess = new Chess();
  chess.loadPgn(record.pgn);
  expect(chess.getHeaders().Result).toBe('1-0');
  await doAct(page, 'postgame');
  await expect(page.locator('#review-board')).toBeVisible();
});
test('Position practice supports all promotion options and a knight', async ({ page }) => {
  await page.goto('/#/train');
  await doAct(page, 'positionTest');
  await page.fill('#pos textarea', '7k/2P5/8/8/8/8/8/6K1 w - - 0 1');
  await page.click('#pos button');
  await page.click('#setup button');
  await notation(page, 'c7c8');
  await expect(page.locator('dialog button.wide')).toHaveCount(4);
  await doAct(page, 'promote:c7c8n');
  await expect(page.locator('.status')).toContainText('insufficient material');
  expect((await state(page)).live.moves).toEqual(['c7c8n']);
});
test('Preset and beginner course preserve the rating tracks and lesson across reload', async ({ page }) => {
  await page.goto('/#/plan');
  await doAct(page, 'applyPreset');
  await expect(page.locator('.stats')).toContainText('1,500');
  await doAct(page, 'track:blitz');
  await expect(page.locator('.stats')).toContainText('1,200');
  await doAct(page, 'go:train');
  await doAct(page, 'intro');
  await notation(page, 'Rxa6');
  await expect(page.locator('.sidepanel')).toContainText('open a-file');
  await doAct(page, 'next');
  await page.reload();
  await expect(page.locator('.sidepanel')).toContainText('Bishop');
  expect((await state(page)).attempts).toHaveLength(0);
});
test('Miss and assisted retry keep the current card until Next', async ({ page }) => {
  await page.route('**/api/compare', (r) =>
    r.fulfill({
      json: { decision: { practical: { reasonable: false } }, explanation: 'Look at the reply.' },
    }),
  );
  await page.goto('/#/home');
  await doAct(page, 'today');
  await expect(page.locator('#puzzle-board')).toBeVisible();
  const p = (await state(page)).session.items[0];
  const b = new Chess(p.fen);
  await notation(page, b.moves({ verbose: true }).find((m) => m.lan !== p.line[0]).lan);
  await expect(page.getByRole('log')).toContainText('Look at the reply.');
  await doAct(page, 'retryDrill');
  await doAct(page, 'hint');
  for (let i = 0; i < p.line.length; i += 2) await notation(page, p.line[i]);
  await expect(page.locator('.sidepanel')).toContainText('Well played');
  const s = await state(page);
  expect(s.session.items[s.session.i].id).toBe(p.id);
  expect(s.attempts).toHaveLength(1);
  expect(s.attempts[0].clean).toBe(false);
  await doAct(page, 'next');
  expect((await state(page)).session.i).toBe(1);
});
test('All five destinations fit compact through large phone widths', async ({ page }) => {
  await page.goto('/#/home');
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    for (const route of ['play', 'analyze', 'train', 'progress', 'home']) {
      await page.locator('.mobile [data-act="go:' + route + '"]').tap();
      await expect(page.locator('.mobile button.active')).toHaveAttribute('data-act', 'go:' + route);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (route === 'play')
        await expect(page.locator('#play-board cg-board')).toBeInViewport({ ratio: 0.99 });
    }
  }
});

test('Game review keeps the board and correct side during a two-move comparison', async ({ page }) => {
  await page.route('**/api/analyze-game', (r) =>
    r.fulfill({
      json: {
        version: 3,
        playerColor: 'black',
        moves: [
          {
            ply: 2,
            moveNumber: 1,
            classification: 'best_or_near_best',
            bestUci: 'e7e5',
            playedSan: 'e5',
            bestSan: 'e5',
            color: 'black',
          },
        ],
        complete: true,
        analyzedMoves: 1,
        total: 1,
      },
    }),
  );
  await page.route('**/api/coach', (r) =>
    r.fulfill({ json: { coach: { message: r.request().postDataJSON().question } } }),
  );
  await page.goto('/#/analyze');
  await doAct(page, 'import');
  await page.fill('#pgn', '1. e4 e5 0-1');
  await page.selectOption('#pgnSide', 'black');
  await page.click('#importForm button');
  await doAct(page, 'ply:1');
  const before = await page.locator('#review-board').getAttribute('data-fen');
  await doAct(page, 'duel');
  await page.selectOption('#candidateA', 'e7e5');
  await page.selectOption('#candidateB', 'c7c5');
  await page.click('#duelForm button');
  await expect(page.locator('#comparison')).toContainText('Compare e5 versus c5');
  await doAct(page, 'close');
  await expect(page.locator('#review-board')).toHaveAttribute('data-fen', before);
  const g = (await state(page)).games[0];
  expect(g.color).toBe('black');
  expect(g.result).toBe('win');
});

test('Slider adjusts mid-game, remembers the level, and defers quieter tips to exact positions', async ({
  page,
}) => {
  const replies = ['e7e5', 'b8c6', 'g8f6'];
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: replies.shift() } }));
  await page.route('**/api/coach-gate', (r) => {
    const { mode, lastMoveSan } = r.request().postDataJSON();
    return r.fulfill({
      json: {
        shouldIntervene: mode === 'every',
        errorMove: false,
        classification: 'best_or_near_best',
        prompt: 'Discuss ' + lastMoveSan,
      },
    });
  });
  await page.route('**/api/analyze-game', (r) =>
    r.fulfill({
      json: {
        version: 3,
        playerColor: 'white',
        complete: true,
        moves: [],
        analyzedMoves: 3,
        total: 3,
      },
    }),
  );
  await page.goto('/#/play');
  const slider = page.getByRole('slider', { name: 'Coach involvement' });
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Every move');
  await notation(page, 'e4');
  await expect(page.getByRole('log')).toContainText('Discuss e4');
  await expect(page.locator('.card.coach .cue')).toHaveCount(0);
  await expect(page.locator('.status')).toContainText('Your move');
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Major errors');
  await page.reload();
  await expect(slider).toHaveValue('0');
  for (const m of ['Nf3', 'Bc4']) {
    await notation(page, m);
    await expect(page.locator('.status')).toContainText('Your move');
    await expect(page.locator('.card.coach .cue')).toHaveCount(0);
  }
  await expect(page.getByRole('log')).toContainText('Discuss e4');
  await expect(page.getByRole('log')).not.toContainText('Discuss Nf3');
  await doAct(page, 'gameMenu');
  await doAct(page, 'resign');
  await expect(page.locator('.savedTips summary')).toContainText('2 tips');
  await doAct(page, 'postgame');
  await page.reload();
  await page.locator('.savedTips summary').click();
  await expect(page.locator('.savedTips')).toContainText('Discuss Nf3');
  await expect(page.locator('.savedTips')).not.toContainText('Discuss e4');
  await doAct(page, 'tip:2');
  const chess = new Chess();
  chess.move('e4');
  chess.move('e5');
  await expect(page.locator('#review-board')).toHaveAttribute('data-fen', chess.fen());
  await expect(page.getByRole('log')).toContainText('Discuss Nf3');
});

test('An old coaching reply cannot interrupt play after a change of level or a takeback', async ({
  page,
}) => {
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: 'e7e5' } }));
  await page.route('**/api/coach-gate', async (r) => {
    await waiting;
    await r.fulfill({
      json: { shouldIntervene: true, errorMove: true, classification: 'mistake', prompt: 'Check the reply.' },
    });
  });
  await page.goto('/#/play');
  const response = page.waitForResponse('**/api/coach-gate');
  await notation(page, 'e4');
  await expect(page.locator('.status')).toContainText('Your move');
  await page.locator('#involvement').press('Home');
  release();
  await response;
  await expect.poll(async () => (await state(page)).live.coaching[0].text).toBe('Check the reply.');
  await expect(page.locator('.card.coach .cue')).toHaveCount(0);
  await doAct(page, 'undo');
  expect((await state(page)).live.coaching).toEqual({});
});

test('Stockfish catches mate in one at minimum involvement and pauses only for the blunder', async ({
  page,
}) => {
  test.skip(!process.env.STOCKFISH_PATH, 'Requires a local Stockfish engine');
  const chess = new Chess();
  chess.move('f3');
  chess.move('e5');
  await page.goto('/#/train');
  await doAct(page, 'positionTest');
  await page.fill('#pos textarea', chess.fen());
  await page.click('#pos button');
  await page.click('#setup button');
  await page.locator('#involvement').press('Home');
  await doAct(page, 'playTab:settings');
  await page.check('#pauseOnError');
  await notation(page, 'g4');
  await expect(page.getByRole('log')).toContainText('Blunder');
  await expect(page.getByRole('log')).toContainText('mate');
  await expect(page.locator('.status')).toContainText('Paused');
  expect((await state(page)).live.moves).toEqual(['g2g4']);
  await doAct(page, 'undo');
  await page.locator('#involvement').press('End');
  await notation(page, 'e4');
  await expect(page.locator('.status')).toContainText('Your move');
  await expect(page.getByRole('log').locator('.msg.coach').last()).toContainText('2. e4');
});
