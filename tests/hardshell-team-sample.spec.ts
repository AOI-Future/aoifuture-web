import { test, expect } from '@playwright/test';
import { validateContactIntake } from '../src/lib/consultation-intake';

const path = '/apps/hardshell/team-sample/';
const pdf = '/apps/hardshell/team-sample/hardshell-team-sample-report.pdf';

test('sample page states its limits and serves the PDF', async ({ page, request }) => {
  await page.goto(path);
  await expect(page.getByText('購入や有料試用の受付はありません。')).toBeVisible();
  await expect(page.getByText('第三者による認証や、サーバーの安全の保証ではありません。')).toBeVisible();
  await expect(page.getByText('価格（検証中の仮の価格）')).toBeVisible();
  await expect(page.getByText('見本は架空の事例に基づく書式例です。')).toBeVisible();
  await expect(page.locator('a[href*="checkout"], a[href*="stripe"], a[href*="gumroad"]')).toHaveCount(0);

  const file = await request.get(pdf);
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 5).toString()).toBe('%PDF-');

  const links = await page.locator('main a[href^="/"]').evaluateAll(nodes => [...new Set(nodes.map(node => node.getAttribute('href')!.split('#')[0]))]);
  for (const link of links) expect((await request.get(link)).status(), link).toBe(200);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('the optional form requires an email only when sent and matches the shared API contract', async ({ page }) => {
  let payload: Record<string, unknown> | undefined;
  let fail = true;
  await page.route('**/api/contact-intake', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill(fail
      ? { status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'storage_unavailable' }) }
      : { status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, receiptId: 'AOI-TEAM1', duplicate: false }) });
  });
  await page.goto(path);
  const send = page.getByRole('button', { name: '意見を送る' });
  await expect(send).toBeEnabled();
  await page.getByLabel(/報告書の使い道/).selectOption({ index: 1 });
  await page.getByLabel(/年US\$599/).selectOption({ index: 1 });
  await page.getByLabel(/第三者の個人情報/).check();
  await page.getByLabel(/に同意します/).check();
  await send.click();
  expect(payload).toBeUndefined();

  await page.getByLabel(/メールアドレス/).fill('test@example.com');
  await page.waitForTimeout(3_100);
  await send.click();
  await expect(page.getByText(/送信できませんでした/)).toBeVisible();
  await expect(page.getByLabel(/メールアドレス/)).toHaveValue('test@example.com');
  const firstKey = payload?.idempotencyKey;

  fail = false;
  await send.click();
  await expect(page.getByText(/AOI-TEAM1/)).toBeVisible();
  expect(payload?.idempotencyKey).toBe(firstKey);
  expect(String(payload?.situation)).toMatch(/^Hardshell Team 見本ページへの意見\n使い道: .+\n価格: .+/);
  expect(validateContactIntake(payload)).toMatchObject({ ok: true });
});
