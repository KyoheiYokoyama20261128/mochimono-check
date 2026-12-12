import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/**
 * 共有モード（第2段階）。開発用の偽物（src/dev/fakeSharedRuntime.ts）を使う: どのメールでもコード 123456 で
 * ログインでき、招待コード K7Q-4MZ で「パパ」の世帯（リスト「保育園」入り）に参加できる
 */

declare global {
  interface Window {
    __fakeShared?: { partnerToggle(itemName: string): void };
  }
}

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
});

const row = (page: Page, name: string) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) });

async function joinPapasHousehold(page: Page) {
  await page.getByRole('textbox', { name: 'メールアドレス' }).fill('mama@example.com');
  await page.getByRole('button', { name: 'コードを送る' }).click();
  // 6桁そろうと自動でログインする
  await page.getByRole('textbox', { name: '6桁のコード' }).fill('123456');
  await page.getByRole('button', { name: /招待コードで参加する/ }).click();
  await page.getByRole('textbox', { name: '招待コード' }).fill('K7Q-4MZ');
  await page.getByRole('textbox', { name: '表示名' }).fill('ママ');
  await page.getByRole('button', { name: '参加する' }).click();
}

test('招待コードで世帯に入ると、相手のチェックが届き、自分のタップで準備OKになる', async ({ page }) => {
  await joinPapasHousehold(page);
  await page.getByRole('link', { name: /保育園/ }).click();
  await expect(page.getByRole('heading', { name: '保育園' })).toBeVisible();
  // パパが朝チェックした持ち物は、チェックした人の名前付きで出る
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');
  await expect(row(page, '着替え')).toContainText('パパ');

  // パパが別の端末でチェックした（Realtime の通知で画面が変わる）
  await page.evaluate(() => window.__fakeShared?.partnerToggle('水筒'));
  await expect(row(page, '水筒')).toHaveAttribute('aria-checked', 'true');

  await row(page, '連絡帳').click();
  await expect(page.getByText('準備OK')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/明日 12\/11\(金\) のアドバイス/)).toBeVisible();
});
