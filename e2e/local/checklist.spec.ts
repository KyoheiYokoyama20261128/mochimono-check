import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/** ローカルモード（第1段階）の毎日の流れ */

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
});

/** 一覧からリストを作り、持ち物を足してチェック画面に入る */
async function createList(page: Page, name: string, items: readonly string[]) {
  await page.getByRole('button', { name: /リストを作成/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await expect(page.getByRole('heading', { name: '持ち物の編集' })).toBeVisible();
  await page.getByRole('button', { name: /持ち物を追加/ }).click();
  const sheet = page.getByRole('dialog');
  for (const item of items) {
    await sheet.getByRole('textbox', { name: /名前/ }).fill(item);
    await sheet.getByRole('button', { name: '追加', exact: true }).click();
    await expect(page.getByText(item, { exact: true })).toBeVisible();
  }
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: '完了' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

const row = (page: Page, name: string) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) });

test('全部チェックすると準備OKになり、アドバイスのシートが開く。閉じても1回のタップで開き直せる', async ({ page }) => {
  await createList(page, '保育園', ['着替え', '連絡帳']);
  await row(page, '着替え').click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('準備OK')).toHaveCount(0);

  await row(page, '連絡帳').click();
  await expect(page.getByText('準備OK')).toBeVisible();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(/明日 12\/11\(金\) のアドバイス/)).toBeVisible();
  // 予報が取れたときだけ出る出典（天気の行の下）
  await expect(sheet.getByText(/天気データ：Open-Meteo/)).toBeVisible();

  // 下の「閉じる」（右上の × も読み上げの名前は「閉じる」）
  await sheet.getByText('閉じる', { exact: true }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole('button', { name: 'アドバイス' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('チェックは再読み込みしても残り、一覧のカードに残りの持ち物が出る', async ({ page }) => {
  await createList(page, '保育園', ['着替え', '連絡帳', '水筒']);
  await row(page, '着替え').click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');

  await page.reload();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: /一覧/ }).click();
  const card = page.getByRole('link', { name: /保育園/ });
  await expect(card).toContainText('1 / 3');
  await expect(card).toContainText('あと：連絡帳、水筒');
});

test('リセットしたあと「元に戻す」でチェックが戻る（design.md 5.12）', async ({ page }) => {
  await createList(page, '保育園', ['着替え', '連絡帳']);
  await row(page, '着替え').click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: /リセット/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リセット' }).click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('status').filter({ hasText: 'リセットしました' })).toBeVisible();

  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: '元に戻す' })).toHaveCount(0);
});

test('リセットのあと持ち物をタップすると「元に戻す」は消える', async ({ page }) => {
  await createList(page, '保育園', ['着替え', '連絡帳']);
  await row(page, '着替え').click();
  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: /リセット/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リセット' }).click();
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeVisible();

  await row(page, '連絡帳').click();
  await expect(page.getByRole('button', { name: '元に戻す' })).toHaveCount(0);
});
