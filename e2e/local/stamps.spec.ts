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

test('台紙のスタンプをタップすると車両の名前が出る。電車図鑑は、もらった車両だけ名前とメダルが出る', async ({ page }) => {
  // 2026年は10種類を1日ずつ。12/1・12/11・12/21 は小田急バス、12/2 は京王バス
  await page.addInitScript(() => {
    const days = ['01', '02', '11', '21'];
    const stamps = days.map((d) => ({ day: `2026-12-${d}`, stampedAt: '2026-12-01T10:00:00.000Z' }));
    localStorage.setItem('mochimono-check:stamps:v1', JSON.stringify({ schemaVersion: 1, stamps }));
  });
  await page.goto('./');
  await page.getByRole('button', { name: /スタンプ帳 4こ/ }).click();
  const book = page.getByRole('dialog', { name: 'スタンプ帳' });
  // 開いたときは、いちばん新しいスタンプの名前
  await expect(book.getByText('12月21日の スタンプ')).toBeVisible();
  await expect(book.getByText('小田急バス', { exact: true })).toBeVisible();
  await book.getByRole('button', { name: /^12月2日 / }).click();
  await expect(book.getByText('12月2日の スタンプ')).toBeVisible();
  await expect(book.getByText('京王バス', { exact: true })).toBeVisible();
  await expect(book.getByText('けいおうバス')).toBeVisible();

  await book.getByRole('button', { name: 'でんしゃずかん' }).click();
  await expect(book.getByText('33しゅるいのうち 2しゅるい')).toBeVisible();
  await expect(book.getByRole('img', { name: 'まだ もらっていない でんしゃ' })).toHaveCount(31);
  await expect(book.getByText('3かい もらったよ。あと 2かいで きん')).toBeVisible();
  await expect(book.getByRole('button', { name: '小田急バス ぎん 3かい' })).toHaveAttribute('aria-pressed', 'true');
  await book.getByRole('button', { name: '京王バス どう 1かい' }).click();
  await expect(book.getByText('1かい もらったよ。あと 2かいで ぎん')).toBeVisible();
});

for (const sky of [true, false]) {
  test(`「視差効果を減らす」の端末でも、10個目のお祝いの電車は旗を引いて走り、台紙もシートも閉じられる（空模様${sky ? 'あり' : 'なし'}）`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 天気が取れなければ空模様は出ない
    if (!sky) await page.route((url) => url.hostname === 'api.open-meteo.com', (route) => route.abort());
    await page.addInitScript(() => {
      if (localStorage.getItem('mochimono-check:stamps:v1') !== null) return;
      const stamps = Array.from({ length: 9 }, (_, i) => ({ day: `2026-12-0${i + 1}`, stampedAt: '2026-12-01T10:00:00.000Z' }));
      localStorage.setItem('mochimono-check:stamps:v1', JSON.stringify({ schemaVersion: 1, stamps }));
    });
    await page.goto('./');
    await createReadyList(page);
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('.sky--clear')).toHaveCount(sky ? 1 : 0);
    const flag = sheet.getByText('おめでとう', { exact: true });
    await expect(flag).toBeVisible();
    // 旗はゆれ続ける（一瞬で終わらない）
    await expect(flag).toHaveCSS('animation-duration', '0.9s');
    await expect(flag).toHaveCSS('animation-iteration-count', 'infinite');

    // 旗のゆれの終わりを「走り終えた」と取り違えて次の車両に替え続けず、同じ車両が画面の中まで走ってくる
    const vehicle = await sheet.locator('.vehicle').elementHandle();
    await expect
      .poll(() => vehicle?.evaluate((el) => (el.isConnected ? el.getBoundingClientRect().right : null)))
      .toBeGreaterThan(40);

    await sheet.getByRole('button', { name: /スタンプ 10こ/ }).click();
    const book = page.getByRole('dialog', { name: 'スタンプ帳' });
    await book.getByRole('button', { name: '閉じる' }).click();
    await expect(book).toBeHidden();
    await sheet.getByText('閉じる', { exact: true }).click();
    await expect(sheet).toBeHidden();
  });
}
