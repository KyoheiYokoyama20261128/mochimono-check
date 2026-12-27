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

test('バックアップを書き出して復元すると、世帯の内容が書き出したときに戻る（design.md 5.21）', async ({ page }) => {
  await page.evaluate(() => {
    // 共有シートが使えない環境として、ダウンロードで書き出す
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'canShare', { value: undefined });
  });
  await joinPapasHousehold(page);
  await page.getByRole('link', { name: 'アプリの設定' }).click();
  const kids = page.getByRole('switch', { name: '子どもモードを使う' });
  await kids.check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '書き出す' }).click();
  const path = await (await download).path();
  await kids.uncheck();
  await expect(kids).toBeEnabled();
  await page.getByRole('button', { name: '一覧' }).click();

  // 書き出したあとに、チェックを1つ変える
  await page.getByRole('link', { name: /保育園/ }).click();
  await row(page, '連絡帳').click();
  await expect(row(page, '連絡帳')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '一覧' }).click();

  await page.getByRole('link', { name: 'アプリの設定' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'ファイルを選んで復元' }).click();
  await (await chooser).setFiles(path);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/世帯のリスト・登録した資料・設定が、すべてこの内容に置き換わります/)).toBeVisible();
  await expect(dialog.getByText(/パートナーの端末にも反映されます/)).toBeVisible();
  await dialog.getByRole('button', { name: '復元する' }).click();
  await expect(page.getByText(/^バックアップから復元しました（リスト1件/)).toBeVisible();

  await page.getByRole('link', { name: /保育園/ }).click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');
  await expect(row(page, '着替え')).toContainText('パパ');
  await expect(row(page, '連絡帳')).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: '一覧' }).click();
  await page.getByRole('link', { name: 'アプリの設定' }).click();
  await expect(kids).toBeChecked();
});
