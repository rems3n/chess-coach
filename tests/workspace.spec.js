import { test, expect } from '@playwright/test';
import { Chess } from 'chess.js';
import { followUp, profile } from '../public/training.js';

const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('coach3:guest')));
const click = (p, name) =>
  p
    .locator('[data-act="' + name + '"]:visible')
    .first()
    .click();
const sample = (id, date, bad = true) => {
  const b = new Chess();
  for (const move of ['f3', 'e5', 'g4']) b.move(move);
  const m = {
    ply: 4,
    fen: b.fen(),
    phase: 'opening',
    choice: true,
    playedSan: bad ? 'Nc6' : 'Qh4#',
    bestUci: 'd8h4',
    bestSan: 'Qh4#',
    impact: bad ? 1 : 0,
    classification: bad ? 'blunder' : 'best',
  };
  b.move(m.playedSan);
  return {
    id,
    opponent: 'Alex',
    color: 'black',
    timeClass: 'rapid',
    result: bad ? 'loss' : 'win',
    endTime: date,
    pgn: b.pgn(),
    analysis: { version: 3, complete: true, moves: [m], criticalPositions: bad ? [m] : [] },
  };
};

test('Only later unassisted decisions in the same track count after a retry', () => {
  const s = { track: 'rapid', games: [sample('original', 100)], attempts: [], focus: {}, notes: {} };
  const first = followUp(s, profile(s));
  s.attempts.push({ at: 110000, id: first.card.id, track: 'rapid' });
  s.games.push(
    sample('older', 108, false),
    sample('later', 120, false),
    { ...sample('practice', 121), assisted: true },
    { ...sample('blitz', 122), timeClass: 'blitz' },
    { ...sample('started', 123), result: 'unfinished' },
    sample('later-miss', 124),
  );
  const result = followUp(s, profile(s));
  expect(result.later.map((x) => x.g.id)).toEqual(['later-miss', 'later']);
  expect(result.misses).toBe(1);
});

test('Today replays the exact missed decision, then offers an unassisted test', async ({ page: p }) => {
  await p.addInitScript((g) => localStorage.setItem('cc_games', JSON.stringify([g])), sample('first', 100));
  await p.goto('/#/home');
  await expect(p.locator('.followUp')).toContainText('Move 2 · Black to play');
  await p.getByText('Retry position', { exact: true }).click();
  await expect(p.getByRole('log')).toContainText('Against Alex, you played Nc6');
  await click(p, 'notation');
  await p.fill('#notationForm input', 'Qh4#');
  await p.click('#notationForm button');
  await expect(p.locator('.player')).toContainText('Position complete');
  await click(p, 'next');
  await p.getByText('Back to Today').click();
  await expect(p.locator('.followUp')).toContainText('No new decisions');
  await p.locator('.followUp').getByText('Play a match').click();
  await expect(p.locator('#type')).toHaveValue('match');
  await expect(p.getByRole('radio', { name: '15+10' })).toBeChecked();
});

for (const width of [320, 1280]) {
  test('Home link, theme and custom clocks at ' + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 800 });
    await p.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: 'c7c6' } }));
    await p.goto('/#/play');
    if (width > 940) await expect(p.locator('main header')).toBeHidden();
    await p.getByRole('button', { name: 'Dark mode' }).click();
    await p.getByRole('link', { name: 'Chess Coach' }).click();
    await expect(p).toHaveURL(/#\/home$/);
    await p.reload();
    await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
    await click(p, 'go:play');
    await click(p, 'setup');
    await p.selectOption('#type', 'match');
    await expect(p.getByRole('radio')).toHaveCount(18);
    await p.getByRole('radio', { name: 'Custom' }).check();
    expect(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await p.fill('#base', '0');
    await p.click('#setup button');
    await expect(p.locator('dialog')).toBeVisible();
    await p.fill('#base', '7');
    await p.fill('#inc', '8');
    await expect(p.locator('#clockDetail')).toContainText('Rapid · 7 min per side + 8 sec per move');
    await p.click('#setup button');
    await expect(p.locator('.clockLabel')).toHaveText('7+8');
    await click(p, 'notation');
    await p.fill('#notationForm input', 'e4');
    await p.click('#notationForm button');
    await expect(p.locator('.status')).toContainText('Your move');
    await p.reload();
    await expect(p.locator('.clockLabel')).toHaveText('7+8');
    const g = (await state(p)).live;
    expect(g.time.w - g.snapshots[0].w).toBe(8000);
    expect(g.time.b - g.snapshots[1].b).toBe(8000);
    await click(p, 'gameMenu');
    await click(p, 'resign');
    const record = (await state(p)).games[0];
    expect(record.timeClass).toBe('rapid');
    expect(record.pgn).toContain('[TimeControl "420+8"]');
    await click(p, 'setup');
    await expect(p.locator('#inc')).toHaveValue('8');
    await p.getByRole('radio', { name: '2+1', exact: true }).check();
    await expect(p.locator('#clockDetail')).toContainText('Bullet');
  });
}
