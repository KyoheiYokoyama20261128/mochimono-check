import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/** バックアップに全部入れる（design.md 5.21）。書き出したファイルを、別の状態の端末で復元する */

const T = '2026-12-01T10:00:00.000Z';
const list = (id: string, name: string) => ({ id, name, sortOrder: 1000, lastResetAt: null, lastResetBy: null, createdAt: T, updatedAt: T, items: [] });
const source = (id: string, title: string) => ({
  id,
  title,
  method: 'manual',
  fileName: null,
  period: { from: '2026-12', to: '2026-12' },
  createdBy: null,
  updatedBy: null,
  createdAt: T,
  updatedAt: T,
  entries: [{ id: `${id}-e`, position: 0, date: '2026-12-15', month: null, heading: '行事', targets: [], content: `${title}の内容`, createdAt: T, updatedAt: T }],
});

/** この端末のデータを入れてから開く */
async function seed(page: Page, data: { list: string; info: string; stampDays: string[] }) {
  await page.goto('./');
  await page.evaluate(
    ([lists, info, stamps]) => {
      localStorage.clear();
      localStorage.setItem('mochimono-check:v1', lists!);
      localStorage.setItem('mochimono-check:info:v1', info!);
      localStorage.setItem('mochimono-check:stamps:v1', stamps!);
    },
    [
      JSON.stringify({ schemaVersion: 7, checklists: [list(`l-${data.list}`, data.list)] }),
      JSON.stringify({ schemaVersion: 1, sources: [source(`s-${data.info}`, data.info)] }),
      JSON.stringify({ schemaVersion: 1, stamps: data.stampDays.map((day) => ({ day, stampedAt: T })) }),
    ],
  );
  await page.reload();
  await expect(page.getByText(data.list)).toBeVisible();
}

const openSettings = (page: Page) => page.getByRole('link', { name: 'アプリの設定' }).click();
const kids = (page: Page) => page.getByRole('switch', { name: '子どもモードを使う' });

async function pick(page: Page, name: string, text: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'ファイルを選んで復元' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

test.beforeEach(async ({ page }) => {
  await setUp(page);
  // 共有シートが使えない環境として、ダウンロードで書き出す
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'canShare', { value: undefined });
  });
});

test('書き出したファイルで、リスト・資料・設定が置き換わり、スタンプは足される', async ({ page }) => {
  await seed(page, { list: '保育園', info: '園だより', stampDays: ['2026-12-01', '2026-12-02'] });
  await openSettings(page);
  await kids(page).check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '書き出す' }).click();
  const file = await download;
  const json = await readFile(await file.path(), 'utf8');

  await seed(page, { list: '旅行', info: '旅のしおり', stampDays: ['2026-12-02', '2026-12-05'] });
  await openSettings(page);
  await expect(kids(page)).not.toBeChecked();
  await pick(page, file.suggestedFilename(), json);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/リスト1件・資料1件・設定・スタンプ2こが入っています/)).toBeVisible();
  await dialog.getByRole('button', { name: '復元する' }).click();

  await expect(page.getByText('バックアップから復元しました（リスト1件・資料1件・設定・スタンプ2こ）')).toBeVisible();
  await expect(page.getByText('保育園')).toBeVisible();
  await expect(page.getByText('旅行')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /スタンプ帳 3こ/ })).toBeVisible();
  await openSettings(page);
  await expect(kids(page)).toBeChecked();
  await page.getByRole('link', { name: /登録情報/ }).click();
  await expect(page.getByText('園だより')).toBeVisible();
  await expect(page.getByText('旅のしおり')).toHaveCount(0);
});

test('リストだけの前のファイルでは、資料・設定・スタンプは今のまま。読めないファイルは確認の前に知らせる', async ({ page }) => {
  await seed(page, { list: '旅行', info: '旅のしおり', stampDays: ['2026-12-05'] });
  await openSettings(page);
  await pick(page, 'broken.json', '{');
  await expect(page.getByRole('alert')).toHaveText(/バックアップファイルを読み込めませんでした/);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await pick(page, 'old.json', JSON.stringify({ schemaVersion: 7, exportedAt: T, checklists: [list('l1', '保育園')] }));
  await expect(page.getByRole('dialog').getByText(/登録した資料・設定・スタンプは今のままです/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '復元する' }).click();
  await expect(page.getByText('バックアップから復元しました（リスト1件）')).toBeVisible();
  await expect(page.getByRole('button', { name: /スタンプ帳 1こ/ })).toBeVisible();
  await openSettings(page);
  await page.getByRole('link', { name: /登録情報/ }).click();
  await expect(page.getByText('旅のしおり')).toBeVisible();
});
