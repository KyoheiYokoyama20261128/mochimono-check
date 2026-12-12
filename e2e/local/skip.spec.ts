import { expect, test, type Locator, type Page } from '@playwright/test';
import { setUp } from '../support';

/** 1回だけスキップ（design.md 5.13）。行を長押し → ［今回はスキップ］ */

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
});

async function createList(page: Page, names: string[]) {
  await page.getByRole('button', { name: /リストを作成/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('保育園');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await page.getByRole('button', { name: /持ち物を追加/ }).click();
  const sheet = page.getByRole('dialog');
  for (const name of names) {
    await sheet.getByRole('textbox', { name: /名前/ }).fill(name);
    await sheet.getByRole('button', { name: '追加', exact: true }).click();
  }
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: '完了' }).click();
}

async function longPress(page: Page, target: Locator) {
  const box = await target.boundingBox();
  if (box === null) throw new Error('行が見えません');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

test('長押し → 今回はスキップで「今回なし」になり、残りをチェックすると準備OK。リセットで元に戻る', async ({ page }) => {
  await createList(page, ['連絡帳', 'シーツ']);
  await expect(page.getByText('持ち物を長押しすると「今回はスキップ」できます')).toBeVisible();

  const sheets = page.getByRole('checkbox', { name: /^シーツ/ });
  await longPress(page, sheets);
  const menu = page.getByRole('dialog', { name: 'シーツ' });
  await menu.getByRole('button', { name: '今回はスキップ' }).click();
  await expect(menu).toHaveCount(0);
  // 長押しで指を離してもチェックしない
  await expect(sheets).toHaveAttribute('aria-checked', 'false');
  await expect(sheets).toHaveAccessibleName(/今回なし/);
  await expect(page.getByText('持ち物を長押しすると「今回はスキップ」できます')).toHaveCount(0);

  await page.getByRole('checkbox', { name: /^連絡帳/ }).click();
  await expect(page.getByText('準備OK')).toBeVisible();
  const advice = page.getByRole('dialog');
  if (await advice.isVisible()) await advice.getByText('閉じる', { exact: true }).click();

  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: 'リセット' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm.getByText('「今回なし」（1個）も元に戻ります。', { exact: false })).toBeVisible();
  await confirm.getByRole('button', { name: 'リセット' }).click();
  await expect(sheets).not.toHaveAccessibleName(/今回なし/);
  await expect(page.getByText('準備OK')).toHaveCount(0);
});

test('最後に残った持ち物をスキップして準備OKになると、チェックのときと同じくアドバイスのシートが開きスタンプがたまる', async ({ page }) => {
  await createList(page, ['絵本', 'タオル']);
  await page.getByRole('checkbox', { name: /^絵本/ }).click();
  await expect(page.getByText('準備OK')).toHaveCount(0);

  await longPress(page, page.getByRole('checkbox', { name: /^タオル/ }));
  await page.getByRole('dialog', { name: 'タオル' }).getByRole('button', { name: '今回はスキップ' }).click();
  await expect(page.getByRole('dialog', { name: 'タオル' })).toHaveCount(0);
  await expect(page.getByText('準備OK')).toBeVisible();
  // スキップのシートを閉じてから、アドバイスのシートが開く（ひとつだけ）
  const advice = page.getByRole('dialog');
  await expect(advice).toHaveCount(1);
  await expect(advice.getByText(/明日 12\/11\(金\) のアドバイス/)).toBeVisible();
  await expect(advice.getByRole('button', { name: /スタンプ 1こ/ })).toBeVisible();
});

test('スキップ中の持ち物をタップするとチェック済みになり、長押しで「スキップをやめる」もできる', async ({ page }) => {
  await createList(page, ['連絡帳', 'シーツ']);
  const sheets = page.getByRole('checkbox', { name: /^シーツ/ });
  await longPress(page, sheets);
  await page.getByRole('dialog', { name: 'シーツ' }).getByRole('button', { name: '今回はスキップ' }).click();
  await expect(sheets).toHaveAccessibleName(/今回なし/);

  await longPress(page, sheets);
  await page.getByRole('dialog', { name: 'シーツ' }).getByRole('button', { name: 'スキップをやめる' }).click();
  await expect(sheets).not.toHaveAccessibleName(/今回なし/);

  await longPress(page, sheets);
  await page.getByRole('dialog', { name: 'シーツ' }).getByRole('button', { name: '今回はスキップ' }).click();
  await sheets.click();
  await expect(sheets).toHaveAttribute('aria-checked', 'true');
  await expect(sheets).not.toHaveAccessibleName(/今回なし/);
});

test('指で長押ししても、離したときにシートが閉じたりチェックされたりしない', async ({ page, context }) => {
  await createList(page, ['連絡帳', 'シーツ']);
  const sheets = page.getByRole('checkbox', { name: /^シーツ/ });
  const box = await sheets.boundingBox();
  if (box === null) throw new Error('行が見えません');
  // Playwright には指で押し続ける操作が無いので、Chromium の DevTools プロトコルで触る
  const cdp = await context.newCDPSession(page);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const menu = page.getByRole('dialog', { name: 'シーツ' });
  await expect(menu).toBeVisible();
  await page.waitForTimeout(300);
  await expect(menu).toBeVisible();
  await expect(sheets).toHaveAttribute('aria-checked', 'false');
});
