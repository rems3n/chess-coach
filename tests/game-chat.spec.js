import { test, expect } from '@playwright/test';

const move = async (page, san) => {
  await page.locator('[data-act="notation"]').click();
  await page.locator('#notationForm input').fill(san);
  await page.locator('#notationForm button').click();
};
const book =
  'In the Caro-Kann, the pawn on c6 protects d5. Black can push the d-pawn there to attack your pawn on e4.';
const challenge =
  'd5 challenges your pawn on e4. Compare exd5 with e5. Which files would open after the exchange?';
const prompt = 'e4 controls d5. If your opponent plays e5, what would you do next?';
const corrected = 'e4 controls d5. Black played c6. What would you do next?';
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('coach3:guest')));

for (const engineFirst of [true, false]) {
  test('One stable lesson uses the actual reply, engine first = ' + engineFirst, async ({ page }) => {
    let resume;
    const wait = new Promise((resolve) => {
      resume = resolve;
    });
    let turns = 0;
    await page.route('**/api/opponent-move', async (r) => {
      if (engineFirst) await wait;
      await r.fulfill({ json: { move: turns++ ? 'd7d5' : 'c7c6' } });
    });
    await page.route('**/api/coach-gate', async (r) => {
      if (!engineFirst) await wait;
      const first = r.request().postDataJSON().lastMoveSan === 'e4';
      await r.fulfill({
        json: {
          shouldIntervene: true,
          classification: 'near_best',
          prompt: first ? prompt : 'Develop a knight.',
          lesson: { text: first ? prompt : 'Develop a knight.', topic: 'opening', priority: 100 },
        },
      });
    });
    await page.route('**/api/coach', (r) =>
      r.fulfill({ json: { coach: { message: 'Keep an eye on d5.' } } }),
    );
    await page.setViewportSize(engineFirst ? { width: 1280, height: 800 } : { width: 390, height: 844 });
    await page.goto('/#/play');
    await page.getByRole('slider').press('End');
    await move(page, 'e4');
    const log = page.getByRole('log');
    const bubbles = log.locator('.msg.coach');
    if (engineFirst) await expect.poll(async () => (await state(page)).live.coaching[0].text).toBe(prompt);
    else await expect.poll(async () => (await state(page)).live.moves.length).toBe(2);
    await expect(log).not.toContainText('stop defending');
    resume();
    await expect(bubbles).toHaveText(['1. e4' + book]);
    await expect(log).not.toContainText('If your opponent plays e5');
    await expect(page.locator('.card.coach .cue')).toHaveCount(0);
    await expect(page.locator('.card.coach')).not.toContainText('Play a move or ask');
    if (process.env.STUDY_PREVIEW)
      await page.screenshot({ path: process.env.STUDY_PREVIEW + '/game-chat-' + engineFirst + '.png' });
    await page.fill('#coachInput', 'Why c6?');
    await page.locator('#coachInput').press('Enter');
    await expect(log).toContainText('Keep an eye on d5.');
    await move(page, 'Nf3');
    await expect(log).toContainText(challenge);
    await expect.poll(async () => (await state(page)).live.moves.length).toBe(4);
    await page.reload();
    await expect(log).toContainText('Why c6?');
    await expect(log.locator('.msg')).toHaveText([
      '1. e4' + book,
      'Why c6?',
      'Keep an eye on d5.',
      '2. Nf3' + challenge,
    ]);
    await page.locator('[data-act="undo"]').click();
    await expect(log).toContainText('Nf3 was rewound');
    await expect(log).not.toContainText(challenge);
    await expect(log).not.toContainText('moving off g1');
    await expect(bubbles.first()).toContainText(book);
    await expect(log).toContainText('Keep an eye on d5.');
    await page.locator('[data-act="setup"]').click();
    await page.locator('#setup button').click();
    await expect(log).not.toContainText('Keep an eye on d5.');
  });
}

test('Restore the legacy e4 banner in the chat just once, including after a reload', async ({ page }) => {
  await page.goto('/#/play');
  await page.getByRole('slider').press('End');
  await page.evaluate((prompt) => {
    const state = JSON.parse(localStorage.getItem('coach3:guest'));
    Object.assign(state.live, {
      moves: ['e2e4', 'c7c6'],
      cue: prompt,
      coaching: { 0: { shown: true, move: '1. e4', text: prompt } },
    });
    delete state.live.chat;
    localStorage.setItem('coach3:guest', JSON.stringify(state));
  }, prompt);
  // A fresh tab reads the saved old-format state without triggering a visibility-change save.
  const other = await page.context().newPage();
  await other.goto('/#/play');
  await expect(other.getByRole('log')).toContainText(corrected);
  await expect(other.locator('.card.coach .cue')).toHaveCount(0);
  await other.locator('[data-act="flip"]').click();
  await other.reload();
  await expect(other.locator('.feed .msg.coach')).toHaveCount(1);
  await expect(other.getByRole('log')).toContainText(corrected);
});

test('A pause shows one warning with Try again', async ({ page }) => {
  await page.route('**/api/coach-gate', (r) =>
    r.fulfill({ json: { shouldIntervene: true, classification: 'mistake', prompt: 'Check the reply.' } }),
  );
  await page.route('**/api/coach', (r) => r.fulfill({ json: {} }));
  await page.goto('/#/play');
  await page.getByRole('slider').press('End');
  await page.locator('[data-act="playTab:settings"]').click();
  await page.check('#pauseOnError');
  await move(page, 'e4');
  const bubbles = page.getByRole('log').locator('.msg.coach');
  await expect(bubbles).toHaveCount(1);
  await expect(bubbles.last()).toContainText('Mistake · Check the reply.');
  await bubbles.last().getByRole('button', { name: 'Try again' }).click();
  await expect(bubbles).toHaveCount(1);
  await expect(bubbles).toContainText('e4 was rewound');
});

test('Every move stays playable when the engine is offline without fabricating lessons', async ({ page }) => {
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: 'c7c6' } }));
  await page.route('**/api/coach-gate', (r) => r.abort());
  await page.goto('/#/play');
  await page.getByRole('slider').press('End');
  await move(page, 'e4');
  await expect.poll(async () => (await state(page)).live.moves.length).toBe(2);
  await expect(page.getByRole('log')).not.toContainText(/undefended|stop defending/);
});

test('Live Sicilian teaches a connected lesson and respects ...Nc6', async ({ page }) => {
  test.skip(!process.env.STOCKFISH_PATH);
  const moves = ['c7c5', 'd7d6', 'b8c6'];
  await page.route('**/api/opponent-move', (r) => r.fulfill({ json: { move: moves.shift() } }));
  await page.goto('/#/play');
  await page.getByRole('slider').press('End');
  const log = page.getByRole('log');
  for (const [san, comment] of [
    ['e4', 'Sicilian Defense'],
    ['Nf3', 'supports d4'],
    ['d4', 'knight on c6'],
  ]) {
    await move(page, san);
    await expect(log).toContainText(comment);
  }
  await expect(log.locator('.msg.coach')).toHaveCount(3);
  await expect(log).not.toContainText(/undefended|stop defending|what would you do next/i);
});

test('Timed coaching and chat use blitz evidence even with rapid selected and a different opponent level', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'coach3:guest',
      JSON.stringify({
        track: 'rapid',
        rapid: 1970,
        blitz: 1210,
        focus: { rapid: 'strategy', blitz: 'pins' },
      }),
    );
  });
  const requests = {};
  await page.route('**/api/opponent-move', (r) => {
    requests.opponent = r.request().postDataJSON();
    return r.fulfill({ json: { move: 'c7c6', effectiveElo: 1600 } });
  });
  await page.route('**/api/coach-gate', (r) => {
    requests.gate = r.request().postDataJSON();
    return r.fulfill({ json: { shouldIntervene: false } });
  });
  await page.route('**/api/coach', (r) => {
    requests.chat = r.request().postDataJSON();
    return r.fulfill({ json: { coach: { message: 'Black played c6.' } } });
  });
  await page.goto('/#/play');
  await page.locator('[data-act="setup"]').click();
  await page.selectOption('#strength', 's1600');
  await page.getByRole('radio', { name: '3+2', exact: true }).check();
  await page.click('#setup button');
  await move(page, 'e4');
  await expect.poll(async () => (await state(page)).live.moves.length).toBe(2);
  await page.fill('#coachInput', 'Why c6?');
  await page.locator('#coachInput').press('Enter');
  await expect(page.getByRole('log')).toContainText('Black played c6.');
  expect(requests.opponent.elo).toBe(1600);
  expect(requests.gate).toMatchObject({ track: 'blitz', rating: 1210, focus: 'pins' });
  expect(requests.chat.studentProfile).toMatchObject({
    track: 'blitz',
    currentRating: 1210,
    focusId: 'pins',
  });
  expect(requests.chat.history.moves).toEqual(['e2e4', 'c7c6']);
});
