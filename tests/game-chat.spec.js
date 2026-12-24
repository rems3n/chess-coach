import { test, expect } from '@playwright/test';

const move = async (page, san) => {
  await page.locator('[data-act="notation"]').click();
  await page.locator('#notationForm input').fill(san);
  await page.locator('#notationForm button').click();
};
const prompt = 'e4 controls d5. If your opponent plays e5, what would you do next?';
const corrected = 'e4 controls d5. Black played c6. What would you do next?';
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('coach3:guest')));

for (const engineFirst of [true, false]) {
  test(
    'Every move posts once in Board coach and uses the actual reply, engine first = ' + engineFirst,
    async ({ page }) => {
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
      if (engineFirst) await expect(log).toContainText(prompt);
      else await expect.poll(async () => (await state(page)).live.moves.length).toBe(2);
      resume();
      await expect(log).toContainText(corrected);
      await expect(log.locator('.msg.coach')).toHaveCount(1);
      await expect(page.locator('.card.coach .cue')).toHaveCount(0);
      await expect(page.locator('.card.coach')).not.toContainText('Play a move or ask');
      if (process.env.STUDY_PREVIEW)
        await page.screenshot({ path: process.env.STUDY_PREVIEW + '/game-chat-' + engineFirst + '.png' });
      await page.fill('#coachInput', 'Why c6?');
      await page.locator('#coachInput').press('Enter');
      await expect(log).toContainText('Keep an eye on d5.');
      await move(page, 'Nf3');
      await expect(log).toContainText('Develop a knight.');
      await expect.poll(async () => (await state(page)).live.moves.length).toBe(4);
      await page.reload();
      await expect(log).toContainText('Why c6?');
      await expect(log).toContainText(corrected);
      await expect(log.locator('.msg.coach')).toHaveCount(3);
      await page.locator('[data-act="undo"]').click();
      await expect(log).toContainText('Nf3 was rewound');
      await expect(log).not.toContainText('Develop a knight.');
      await expect(log).toContainText('Keep an eye on d5.');
      await page.locator('[data-act="setup"]').click();
      await page.locator('#setup button').click();
      await expect(log).not.toContainText('Keep an eye on d5.');
    },
  );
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
