import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

async function iphone(page, live) {
  await page.addInitScript((live) => {
    window.events = [];
    window.webkit = {
      messageHandlers: { chessCoach: { postMessage: (data) => window.events.push(JSON.parse(data)) } },
    };
    if (live) localStorage.setItem('coach3:guest', JSON.stringify({ live }));
  }, live);
  await page.goto('/#/play');
  await page.waitForFunction(() => window.events?.some((x) => x.state?.game));
}
const state = (page) => page.evaluate(() => window.events.findLast((e) => e.type === 'state').state);
const send = (page, action, value, key) =>
  page.evaluate(
    ([action, value, key]) => {
      const last = window.events.findLast((e) => e.type === 'state').state;
      return window.chessCoachV1({ action, value, key: key ?? last.game?.key });
    },
    [action, value, key],
  );
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test('Swift bridge uses the same legal moves, verified coaching, history and account-free chat', async ({
  page,
}) => {
  test.skip(!process.env.STOCKFISH_PATH);
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: 'c7c6', effectiveElo: 1450 } }));
  await iphone(page);
  await expect(page.locator('.mobile')).toBeHidden();
  const start = (await state(page)).game;
  expect(start.legal).toHaveLength(20);
  await send(page, 'move', 'e2e5');
  expect((await state(page)).game.moves).toEqual([]);
  await send(page, 'mode', 'every');
  await send(page, 'move', 'e2e4');
  await expect.poll(async () => (await state(page)).game.messages[0]?.text).toContain('Caro-Kann');
  const after = (await state(page)).game;
  expect(after.moves).toEqual(['e4', 'c6']);
  await send(page, 'move', 'g1f3', start.key);
  expect((await state(page)).game.moves).toEqual(['e4', 'c6']);
  await send(page, 'ask', 'Why c6?');
  const answer = await state(page);
  expect(answer.game.messages.at(-1).text).toContain('Black played c6');
  expect(answer.game.messages[0]).toEqual(after.messages[0]);
  if (process.env.SWIFT_SAMPLE)
    writeFileSync(process.env.SWIFT_SAMPLE, JSON.stringify({ version: 1, type: 'state', state: answer }));
  await send(page, 'share');
  expect(await page.evaluate(() => window.events.findLast((e) => e.type === 'pgn').text)).toContain(
    '1. e4 c6',
  );
  await send(page, 'flip');
  expect((await state(page)).game.orientation).toBe('b');
  await send(page, 'undo');
  expect((await state(page)).game.moves).toEqual([]);
  await send(page, 'tab', 'train');
  await expect.poll(async () => (await state(page)).tab).toBe('train');
  await send(page, 'tab', 'play');
  await expect.poll(async () => (await state(page)).game?.id).toBe(start.id);
});
test('iPhone settings hand off to shared setup and match rules prevent assistance', async ({ page }) => {
  await iphone(page);
  await send(page, 'setup');
  await expect.poll(async () => (await state(page)).modal).toBe(true);
  await page.selectOption('#type', 'match');
  await page.getByRole('radio', { name: '3+2', exact: true }).check();
  await page.click('#setup button');
  await expect.poll(async () => (await state(page)).game.silent).toBe(true);
  const g = (await state(page)).game;
  expect(g.control).toBe('3+2');
  expect(g.white).toBe(180000);
  expect(g.anchor).toBeGreaterThan(0);
  expect(g.canUndo).toBe(false);
  await send(page, 'mode', 'every');
  await send(page, 'pause');
  await send(page, 'ask', 'What should I play?');
  const match = (await state(page)).game;
  expect(match.paused).toBe(false);
  expect(match.mode).not.toBe('every');
  expect(match.messages).toEqual([]);
});
test('Native promotion choices preserve all four legal options', async ({ page }) => {
  const b = new Chess('7k/2P5/8/8/8/8/8/K7 w - - 0 1');
  await iphone(page, {
    id: 'promo',
    start: b.fen(),
    type: 'practice',
    moves: [],
    snapshots: [],
    marks: [],
    coaching: {},
    side: 'w',
    elo: 1450,
    control: '0',
    time: { w: 0, b: 0 },
    anchor: 0,
    paused: false,
    revision: 0,
    chat: [],
  });
  expect((await state(page)).game.legal.filter((m) => m.startsWith('c7c8')).sort()).toEqual([
    'c7c8b',
    'c7c8n',
    'c7c8q',
    'c7c8r',
  ]);
  await send(page, 'move', 'c7c8n');
  expect((await state(page)).game.pieces.c8).toBe('wn');
  expect((await state(page)).game.result).toBe('draw');
});
