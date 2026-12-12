import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/**
 * スタンプ帳（design.md 5.15）。時刻は 2026-12-10 20:00 なので対象日は 12/11。
 * 世帯（ローカルモードは端末）で1日1個、準備OKにしたときに押す
 */

test.beforeEach(async ({ page }) => {
  await setUp(page);
});

async function createReadyList(page: Page) {
  await page.getByRole('button', { name: /リストを作成/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('保育園');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await page.getByRole('button', { name: /持ち物を追加/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: /名前/ }).fill('連絡帳');
  await sheet.getByRole('button', { name: '追加', exact: true }).click();
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: '完了' }).click();
  await page.getByRole('checkbox', { name: /^連絡帳/ }).click();
  await expect(page.getByText('準備OK')).toBeVisible();
}

test('準備OKでスタンプが1つたまり、リセットしてもう一度準備OKにしても1つのまま。一覧から台紙を開ける', async ({ page }) => {
  await page.goto('./');
  // まだ1つも無いときは一覧に入口を出さない
  await expect(page.getByRole('button', { name: /スタンプ帳/ })).toHaveCount(0);
  await createReadyList(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: /スタンプ 1こ/ })).toBeVisible();
  await expect(sheet.getByRole('img', { name: /^12月11日 / })).toBeVisible();
  await expect(sheet.getByText('たまったよ')).toHaveCount(0);
  await sheet.getByText('閉じる', { exact: true }).click();

  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: 'リセット' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リセット' }).click();
  await page.getByRole('checkbox', { name: /^連絡帳/ }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /スタンプ 1こ/ })).toBeVisible();
  await page.getByRole('dialog').getByText('閉じる', { exact: true }).click();

  await page.getByRole('button', { name: '一覧' }).click();
  await page.getByRole('button', { name: /スタンプ帳 1こ/ }).click();
  const book = page.getByRole('dialog', { name: 'スタンプ帳' });
  await expect(book.getByText('ぜんぶで 1こ')).toBeVisible();
  await expect(book.getByRole('img', { name: /^12月11日 / })).toBeVisible();
  await expect(book.getByLabel('2こめ まだ')).toBeVisible();
});

test('10個目のスタンプの日は「スタンプ 10こ たまったよ！」とお祝いし、台紙に10個並ぶ', async ({ page }) => {
  // 12/1〜12/9 の9個を押してある端末
  await page.addInitScript(() => {
    if (localStorage.getItem('mochimono-check:stamps:v1') !== null) return;
    const stamps = Array.from({ length: 9 }, (_, i) => ({ day: `2026-12-0${i + 1}`, stampedAt: '2026-12-01T10:00:00.000Z' }));
    localStorage.setItem('mochimono-check:stamps:v1', JSON.stringify({ schemaVersion: 1, stamps }));
  });
  await page.goto('./');
  await createReadyList(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('スタンプ 10こ たまったよ！')).toBeVisible();
  await expect(sheet.getByText('おめでとう', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: /スタンプ 10こ/ }).click();
  const book = page.getByRole('dialog', { name: 'スタンプ帳' });
  await expect(book.getByText('ぜんぶで 10こ')).toBeVisible();
  await expect(book.getByRole('img', { name: /^12月11日 / })).toBeVisible();
});
