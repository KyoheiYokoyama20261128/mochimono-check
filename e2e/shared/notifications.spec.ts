import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/**
 * 通知の設定（design.md 5.17）。共有モードの偽物（src/dev/fakeSharedRuntime.ts）には中継サーバーが無いので、
 * 「この端末」は使えない理由を出し、世帯で共通の設定（通知するリスト・種類・時刻）だけを切り替える
 */

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
});

async function joinPapasHousehold(page: Page) {
  await page.getByRole('textbox', { name: 'メールアドレス' }).fill('mama@example.com');
  await page.getByRole('button', { name: 'コードを送る' }).click();
  await page.getByRole('textbox', { name: '6桁のコード' }).fill('123456');
  await page.getByRole('button', { name: /招待コードで参加する/ }).click();
  await page.getByRole('textbox', { name: '招待コード' }).fill('K7Q-4MZ');
  await page.getByRole('textbox', { name: '表示名' }).fill('ママ');
  await page.getByRole('button', { name: '参加する' }).click();
  await expect(page.getByRole('link', { name: /保育園/ })).toBeVisible();
}

test('通知するリスト（既定はオフ）・知らせる日・種類・時刻を切り替えると保存され、開き直しても残る', async ({ page }) => {
  await joinPapasHousehold(page);
  await page.getByRole('link', { name: 'アプリの設定' }).click();
  await page.getByRole('link', { name: '通知の設定' }).click();
  await expect(page.getByRole('heading', { name: '通知の設定' })).toBeVisible();

  // 中継サーバーが無いビルドなので、この端末では受け取れない
  await expect(page.getByText('通知を送るサーバー（中継サーバー）が設定されていません')).toBeVisible();

  const list = page.getByRole('switch', { name: '保育園' });
  await expect(list).not.toBeChecked();
  await list.check();
  await expect(list).toBeChecked();

  await page.getByRole('switch', { name: '相手が準備OKにした' }).uncheck();
  await page.getByRole('combobox', { name: '知らせる時刻' }).selectOption('21:00');

  // 戻って開き直しても残る（世帯の設定として保存されている）
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('link', { name: '通知の設定' }).click();
  await expect(page.getByRole('switch', { name: '保育園' })).toBeChecked();
  await expect(page.getByRole('switch', { name: '相手が準備OKにした' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: '準備がまだ' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '知らせる時刻' })).toHaveValue('21:00');

  // オンにしたリストは「準備がまだ」で知らせる日（持って行く日）を選べる（既定はすべて。design.md 5.17・Q29）
  const days = page.getByRole('group', { name: '「保育園」の「準備がまだ」で知らせる日' });
  for (const name of ['月曜日', '土曜日', '日曜日', '祝日']) {
    await expect(days.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await days.getByRole('button', { name: '土曜日' }).click();
  await days.getByRole('button', { name: '日曜日' }).click();
  await days.getByRole('button', { name: '祝日', exact: true }).click();
  await expect(days.getByRole('button', { name: '土曜日' })).toHaveAttribute('aria-pressed', 'false');
  // 持って行く日が月〜金なら、21:00 の通知は日〜木に届く（Q30）
  await expect(days.getByText('通知が届くのは 日〜木 の 21:00 です（次の日の分）。')).toBeVisible();

  // 戻って開き直しても残る
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('link', { name: '通知の設定' }).click();
  const reopened = page.getByRole('group', { name: '「保育園」の「準備がまだ」で知らせる日' });
  await expect(reopened.getByRole('button', { name: '月曜日' })).toHaveAttribute('aria-pressed', 'true');
  await expect(reopened.getByRole('button', { name: '金曜日' })).toHaveAttribute('aria-pressed', 'true');
  await expect(reopened.getByRole('button', { name: '土曜日' })).toHaveAttribute('aria-pressed', 'false');
  await expect(reopened.getByRole('button', { name: '日曜日' })).toHaveAttribute('aria-pressed', 'false');
  await expect(reopened.getByRole('button', { name: '祝日', exact: true })).toHaveAttribute('aria-pressed', 'false');

  // お休みの期間（夏休みなど。design.md 5.17・Q34）を足す。順が逆なら理由を出す
  const breaks = page.getByRole('group', { name: '「保育園」のお休みの期間' });
  await breaks.getByRole('button', { name: '期間を足す' }).click();
  const sheet = page.getByRole('dialog', { name: 'お休みの期間を足す' });
  await sheet.getByLabel('始まりの日').fill('2099-08-31');
  await sheet.getByLabel('終わりの日').fill('2099-07-21');
  await sheet.getByRole('button', { name: '足す', exact: true }).click();
  await expect(sheet.getByRole('alert')).toHaveText('終わりの日は、始まりの日と同じかそれより後にしてください');
  await sheet.getByLabel('始まりの日').fill('2099-07-21');
  await sheet.getByLabel('終わりの日').fill('2099-08-31');
  await sheet.getByRole('button', { name: '足す', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(breaks.getByText('2099年7/21(火)〜2099年8/31(月)')).toBeVisible();
  // 確認してから消す
  await breaks.getByRole('button', { name: /を削除$/ }).click();
  await page.getByRole('button', { name: '削除する' }).click();
  await expect(breaks.getByRole('listitem')).toHaveCount(0);

  // リストの通知をオフにすると、知らせる日も出なくなる
  await page.getByRole('switch', { name: '保育園' }).uncheck();
  await expect(reopened).toHaveCount(0);
  await page.getByRole('switch', { name: '保育園' }).check();

  // 「準備がまだ」をオフにすると時刻は選べない
  await page.getByRole('switch', { name: '準備がまだ' }).uncheck();
  await expect(page.getByRole('combobox', { name: '知らせる時刻' })).toBeDisabled();
});
