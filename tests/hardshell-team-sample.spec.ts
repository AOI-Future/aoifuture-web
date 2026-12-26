import { test, expect, type Page } from '@playwright/test';
import { validateContactIntake } from '../src/lib/consultation-intake';

// playwright.hardshell-team-sample.config.ts runs this file with the form on, off, and behind Turnstile.
const mode = () => test.info().project.name || 'enabled';

const path = '/apps/hardshell/team-sample/';
const pdf = '/apps/hardshell/team-sample/hardshell-team-sample-report.pdf';

test('sample page states its limits and serves the PDF', async ({ page, request }) => {
  test.skip(mode() !== 'enabled', 'form enabled only');
  await page.goto(path);
  await expect(page.getByText('購入や有料試用の受付はありません。')).toBeVisible();
  await expect(page.getByText('第三者による認証や、サーバーの安全の保証ではありません。')).toBeVisible();
  await expect(page.getByText('価格（検証中の仮の価格）')).toBeVisible();
  await expect(page.getByText('記録の本体は、ご利用者のサーバーに置きます。外部での受領記録を使う場合だけ、ご利用者が選んだ点検結果の要約をHardshellの運営者が受け取る予定です。')).toBeVisible();
  await expect(page.getByText('見本は架空の事例に基づく書式例です。')).toBeVisible();
  await expect(page.locator('a[href*="checkout"], a[href*="stripe"], a[href*="gumroad"]')).toHaveCount(0);

  // Links that open a new tab say so in their names.
  for (const link of await page.locator('main a[target="_blank"]').all()) await expect(link).toHaveAccessibleName(/新しいタブ/);

  const file = await request.get(pdf);
  expect(file.status()).toBe(200);
  const body = (await file.body()).toString('latin1');
  expect(body.startsWith('%PDF-')).toBe(true);
  // Real text with a title and language, and no OS build in the metadata.
  expect(body).toContain('/ToUnicode');
  expect(body).toContain('/Lang (ja)');
  expect(body).toContain('/Title');
  expect(body).toContain('+NotoSansJP-Regular');
  expect(body).not.toMatch(/Hiragino|macOS Version|\/Author|\/Users\//);

  const links = await page.locator('main a[href^="/"]').evaluateAll(nodes => [...new Set(nodes.map(node => node.getAttribute('href')!.split('#')[0]))]);
  for (const link of links) expect((await request.get(link)).status(), link).toBe(200);
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('the optional form requires an email only when sent and matches the shared API contract', async ({ page }) => {
  test.skip(mode() !== 'enabled', 'form enabled only');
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

async function fillForm(page: Page) {
  await page.getByLabel(/報告書の使い道/).selectOption({ index: 1 });
  await page.getByLabel(/年US\$599/).selectOption({ index: 1 });
  await page.getByLabel(/メールアドレス/).fill('test@example.com');
  await page.getByLabel(/第三者の個人情報/).check();
  await page.getByLabel(/に同意します/).check();
}

test('failures explain what the sender can do', async ({ page }) => {
  test.skip(mode() !== 'enabled', 'form enabled only');
  let reply: { status: number; body: Record<string, unknown> } = { status: 500, body: {} };
  await page.route('**/api/contact-intake', route => route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.body) }));
  await page.goto(path);
  await fillForm(page);
  const cases: Array<[number, Record<string, unknown>, RegExp]> = [
    [429, { error: 'rate_limited', retryAfter: 86400 }, /上限に達しました。.*明日以降/],
    [429, { error: 'rate_limited', retryAfter: 3600 }, /上限に達しました。.*1時間ほどおいて/],
    [400, { error: 'validation_failed', fields: { email: 'invalid_email' } }, /入力内容に不備/],
    [400, { error: 'validation_failed', fields: { 'antiSpam.formStartedAt': 'form_expired' } }, /再読み込み/],
    [400, { error: 'validation_failed', fields: { 'antiSpam.formStartedAt': 'submitted_too_quickly' } }, /送信が早すぎたため.*数秒おいて/],
    // No site key here, so there is no check for the sender to finish.
    [400, { error: 'turnstile_token_missing' }, /^送信できませんでした。.*時間をおいて/],
    [503, { error: 'storage_unavailable' }, /時間をおいて/],
  ];
  for (const [status, body, message] of cases) {
    reply = { status, body };
    await page.getByRole('button', { name: '意見を送る' }).click();
    await expect(page.getByRole('status')).toHaveText(message);
    await expect(page.getByLabel(/メールアドレス/)).toHaveValue('test@example.com');
  }
});

test('a disabled intake shows the contact page instead of the form', async ({ page }) => {
  test.skip(mode() !== 'disabled', 'form disabled only');
  await page.goto(path);
  await expect(page.getByText(/このフォームは準備中です/)).toBeVisible();
  await expect(page.locator('#feedback a[href="/contact"]')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
});

test('Turnstile blocks sending until each token arrives and fits a 320px screen', async ({ page }) => {
  test.skip(mode() !== 'turnstile', 'Turnstile only');
  await page.setViewportSize({ width: 320, height: 720 });
  // Stand-in for the real script: the test decides when a token arrives.
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ contentType: 'text/javascript', body: `
    window.turnstile = {
      render(element, options) { window.widget = options; element.innerHTML = '<div style="height:65px;width:' + (options.size === 'compact' ? 150 : 300) + 'px"></div>'; return 'w'; },
      reset() { window.resets = (window.resets || 0) + 1; },
    };` }));
  const tokens: unknown[] = [];
  await page.route('**/api/contact-intake', async route => {
    tokens.push(route.request().postDataJSON().antiSpam.turnstileToken);
    await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'turnstile_invalid' }) });
  });
  type Widget = Window & { widget?: { size: string; callback: (token: string) => void; 'expired-callback': () => void; 'error-callback': () => void }; resets?: number };
  const give = (token: string) => page.evaluate(value => (window as Widget).widget!.callback(value), token);
  await page.goto(path);
  await page.waitForFunction(() => !!(window as Widget).widget);
  expect(await page.evaluate(() => (window as Widget).widget!.size)).toBe('compact');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await fillForm(page);
  const send = page.getByRole('button', { name: '意見を送る' });
  await expect(send).toBeDisabled();
  await page.getByLabel(/メールアドレス/).press('Enter');
  expect(tokens).toEqual([]);

  await give('expired');
  await expect(send).toBeEnabled();
  await page.evaluate(() => (window as Widget).widget!['expired-callback']());
  await expect(send).toBeDisabled();

  await give('failed');
  await expect(send).toBeEnabled();
  await page.evaluate(() => (window as Widget).widget!['error-callback']());
  await expect(send).toBeDisabled();

  await give('first');
  await send.click();
  await expect(page.getByRole('status')).toHaveText(/確認ができませんでした/);
  await expect(send).toBeDisabled();
  expect(await page.evaluate(() => (window as Widget).resets)).toBe(1);
  await give('second');
  await send.click();
  await expect.poll(() => tokens).toEqual(['first', 'second']);
});
