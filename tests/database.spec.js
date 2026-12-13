import { test, expect } from '@playwright/test';
test('Two accounts keep estimates isolated across sign-out and a new device', async ({ page, browser }) => {
  test.skip(!process.env.COACH_LOCAL_DB_TEST, 'Local disposable database only');
  const id = Date.now();
  async function login(p, i, create) {
    await p.goto('/#/profile');
    await p.fill('#authEmail', 'student' + i + id + '@example.test');
    await p.fill('#authPassword', 'test-' + id);
    await p.click(create ? '#accountForm [value=register]' : '#accountForm .primary');
    await expect(p.locator('[data-act="logout"]')).toBeVisible();
  }
  await login(page, 1, true);
  await page.fill('#rapid', '1593');
  await page.click('[data-act="saveProfile"]');
  await expect(page.locator('#toast')).toContainText('Profile saved');
  await page.click('[data-act="logout"]');
  await expect(page.locator('#authEmail')).toBeVisible();
  await login(page, 2, true);
  await expect(page.locator('#rapid')).toHaveValue('');
  const other = await browser.newPage();
  try {
    await login(other, 1, false);
    await expect(other.locator('#rapid')).toHaveValue('1593');
  } finally {
    await other.close();
  }
});
