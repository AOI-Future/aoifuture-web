import { test, expect } from '@playwright/test';

test('general contact uses the shared endpoint without a stage', async ({ page }) => {
  let payload: Record<string, unknown> | undefined;
  await page.route('**/api/contact-intake', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, receiptId: 'AOI-CONTACT1', duplicate: false }) });
  });
  await page.goto('/contact');
  await page.getByLabel(/お問い合わせの種類/).selectOption('Interview / Speaking');
  await page.getByLabel(/内容/).fill('公開イベントでの登壇について相談したいです。');
  await page.getByLabel(/返信先メールアドレス/).fill('test@example.com');
  await page.getByLabel(/機密情報/).check();
  await page.getByLabel(/プライバシーポリシー/).check();
  await page.waitForTimeout(3_100);
  await page.getByRole('button', { name: '送信する' }).click();
  await expect(page.getByText(/AOI-CONTACT1/)).toBeVisible();
  expect(payload).toMatchObject({ source: 'aoifuture.com/contact', inquiryType: 'Interview / Speaking' });
  expect(payload).not.toHaveProperty('stage');
});
test('Hardshell early access pre-fills the shared form and states how data is handled', async ({ page }) => {
  let payload: Record<string, unknown> | undefined;
  await page.route('**/api/contact-intake', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, receiptId: 'AOI-EARLY1', duplicate: false }) });
  });
  await page.goto('/contact?topic=hardshell-early-access');
  await expect(page.getByRole('heading', { name: 'Hardshell Solo Guardian early access' })).toBeVisible();
  await expect(page.getByText(/Signing up is free, takes no payment/)).toBeVisible();
  await expect(page.getByText(/cannot be purchased|現在は購入できません/)).toHaveCount(0);
  await expect(page.getByText(/about 90 days after our last contact/)).toBeVisible();
  await expect(page.getByLabel(/お問い合わせの種類/)).toHaveValue('AOI Future / NICTIA');
  await page.getByLabel(/返信先メールアドレス/).fill('test@example.com');
  await page.getByLabel(/機密情報/).check();
  await page.getByLabel(/プライバシーポリシー/).check();
  await page.waitForTimeout(3_100);
  await page.getByRole('button', { name: '送信する' }).click();
  await expect(page.getByText(/AOI-EARLY1/)).toBeVisible();
  expect(payload).toMatchObject({ source: 'aoifuture.com/contact', inquiryType: 'AOI Future / NICTIA' });
  expect(String(payload?.situation)).toMatch(/^Hardshell Solo Guardian early access/);
});

test('contact page ignores other topic values', async ({ page }) => {
  for (const path of ['/contact', '/contact?topic=unknown-topic-text']) {
    await page.goto(path);
    await expect(page.getByLabel(/お問い合わせの種類/)).toHaveValue('');
    await expect(page.getByLabel(/^内容/)).toHaveValue('');
    await expect(page.getByText(/Solo Guardian|unknown-topic-text/)).toHaveCount(0);
  }
});
