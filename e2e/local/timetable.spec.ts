import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/** 時間割・今日使わない持ち物をたたむ（design.md 5.18）。時刻は木曜 20:00 なので、対象日は明日の金曜 */

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
  await page.getByRole('button', { name: /リストを作成/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('小学校');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await addItem(page, '連絡帳');
  await addItem(page, '上履き', '月曜日');
});

const actions = (page: Page) => page.getByRole('region', { name: '操作' });

/** 持ち物の編集の画面で1件足す（weekday を渡せば、その曜日だけ） */
async function addItem(page: Page, name: string, weekday?: string) {
  await page.getByRole('button', { name: /持ち物を追加/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: /名前/ }).fill(name);
  if (weekday !== undefined) {
    await sheet.getByRole('radio', { name: '曜日' }).check({ force: true });
    await sheet.getByRole('button', { name: weekday }).click();
  }
  await sheet.getByRole('button', { name: '追加', exact: true }).click();
  await sheet.getByRole('button', { name: '閉じる' }).click();
}

/** 持ち物の編集 → チェック画面 → リストの設定で、スイッチを入れて、チェック画面に戻る */
async function turnOn(page: Page, ...labels: string[]) {
  await actions(page).getByRole('button', { name: '完了' }).click();
  await page.getByRole('link', { name: 'リストの設定' }).click();
  for (const label of labels) {
    const toggle = page.getByRole('switch', { name: label });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(toggle).toBeChecked();
  }
  await page.getByRole('button', { name: '戻る' }).click();
}

test('既定ではどちらも出ない（使わない持ち物は、今までどおり薄く並ぶ）', async ({ page }) => {
  await expect(page.getByRole('link', { name: '時間割' })).toHaveCount(0);
  await actions(page).getByRole('button', { name: '完了' }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /上履き.*明日は使いません/ })).toBeVisible();
  await expect(page.getByText(/使わない持ち物/)).toHaveCount(0);
});

test('時間割で教科を足して曜日をまとめて直し、チェック画面では明日使わない持ち物をたたむ', async ({ page }) => {
  await turnOn(page, '時間割を使う', '今日使わない持ち物をたたむ');
  await actions(page).getByRole('link', { name: '編集' }).click();
  await page.getByRole('link', { name: '時間割' }).click();

  // 毎日の持ち物（連絡帳）は表に出ない。変えるまで保存できない
  await expect(page.getByRole('rowheader')).toHaveText(['上履き']);
  const save = actions(page).getByRole('button', { name: '保存' });
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: '国語', exact: true }).click();
  await expect(page.getByRole('button', { name: '国語', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '国語 月曜日' }).click();
  await page.getByRole('button', { name: '国語 金曜日' }).click();
  await expect(page.getByRole('button', { name: '国語 金曜日' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '算数', exact: true }).click();
  await page.getByRole('button', { name: '算数 火曜日' }).click();
  // 曜日を選ばない教科は追加されない
  await page.getByRole('button', { name: '音楽', exact: true }).click();
  await expect(page.getByText('「音楽」は、使う曜日を押すと追加されます')).toBeVisible();
  await save.click();

  await expect(page.getByRole('heading', { name: '持ち物の編集' })).toBeVisible();
  await expect(page.getByRole('list', { name: '持ち物' }).getByRole('listitem')).toHaveCount(4);
  await actions(page).getByRole('button', { name: '完了' }).click();

  // 明日（金曜）に使う物だけが並ぶ。たたんだ物は数えない
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /^国語/ })).toBeVisible();
  const fold = page.getByText('明日使わない持ち物 2件');
  await fold.click();
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  // たたんだ中でもチェックでき、場所は動かない
  await page.getByRole('checkbox', { name: /^算数/ }).click();
  await expect(page.getByRole('list', { name: '明日使わない持ち物 2件' }).getByRole('checkbox', { name: /^算数/ })).toBeChecked();
  await page.getByRole('checkbox', { name: /^連絡帳/ }).click();
  await expect(page.getByText('準備OK')).toHaveCount(0);
});

test('時間割: 変えたまま戻るときと、使う曜日の無くなった持ち物を保存するときは確認する', async ({ page }) => {
  await turnOn(page, '時間割を使う');
  await actions(page).getByRole('link', { name: '編集' }).click();
  await page.getByRole('link', { name: '時間割' }).click();
  await page.getByRole('button', { name: '上履き 月曜日' }).click();

  await page.getByRole('button', { name: '戻る' }).click();
  const leave = page.getByRole('dialog', { name: '保存せずに戻りますか？' });
  await leave.getByRole('button', { name: 'キャンセル' }).click();

  await actions(page).getByRole('button', { name: '保存' }).click();
  const remove = page.getByRole('dialog', { name: '使う曜日の無い持ち物を削除しますか？' });
  await expect(remove).toContainText('「上履き」');
  await remove.getByRole('button', { name: '削除して保存' }).click();
  await expect(page.getByRole('heading', { name: '持ち物の編集' })).toBeVisible();
  await expect(page.getByRole('list', { name: '持ち物' }).getByRole('listitem')).toHaveCount(1);
});

test('子どもモードでは、たたんだ持ち物を見出しごと出さない', async ({ page }) => {
  await turnOn(page, '今日使わない持ち物をたたむ');
  await expect(page.getByText('明日使わない持ち物 1件')).toBeVisible();
  await page.goto('./#/settings');
  await page.getByRole('switch', { name: '子どもモードを使う' }).check();
  await expect(page.getByRole('switch', { name: '子どもモードを使う' })).toBeChecked();
  await page.goto('./');
  await page.getByRole('link', { name: /小学校/ }).click();
  await actions(page).getByRole('button', { name: '子どもモード' }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByText(/使わない持ち物/)).toHaveCount(0);
});
