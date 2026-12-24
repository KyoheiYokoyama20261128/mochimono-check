import { expect, test, type Page } from '@playwright/test';
import { setUp } from '../support';

/**
 * 季節の景色・誕生日の電車（design-advice.md 5.3b）。時刻は 2026-12-10 20:00 なので対象日は 12/11（クリスマスの飾りの期間）
 */

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await page.goto('./');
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

test('対象日がクリスマスの期間なら、空にクリスマスの飾りが出る。誕生日が無ければお祝いは出ない', async ({ page }) => {
  await createReadyList(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('img', { name: /季節の飾り：クリスマス/ })).toBeVisible();
  // いらすとやのツリーが読み込めている（Q-A48。空のサンタのそりは Q-A50 で削除）
  const tree = sheet.locator('img.sky__ground-deco');
  await expect(tree).toBeVisible();
  await expect.poll(() => tree.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await expect(sheet.getByText(/おたんじょうび/)).toHaveCount(0);
  await expect(sheet.getByText('おめでとう', { exact: true })).toHaveCount(0);
});

test('明日が誕生日なら「あしたは …の おたんじょうび！」と出て、電車が「おめでとう」の旗を引く。消すと出なくなる', async ({ page }) => {
  await page.goto('./#/settings');
  await page.getByRole('button', { name: 'お誕生日を登録' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: '名前' }).fill('さくらちゃん');
  await form.getByLabel('月', { exact: true }).selectOption('12');
  await form.getByLabel('日', { exact: true }).selectOption('11');
  await form.getByRole('button', { name: '登録', exact: true }).click();
  const list = page.getByRole('list', { name: '登録したお誕生日' });
  await expect(list.getByText('さくらちゃん')).toBeVisible();
  await expect(list.getByText('12月11日')).toBeVisible();

  await page.goto('./');
  await createReadyList(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('あしたは さくらちゃんの おたんじょうび！')).toBeVisible();
  await expect(sheet.getByText('おめでとう', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('img', { name: /お誕生日の風船/ })).toBeVisible();
  await sheet.getByText('閉じる', { exact: true }).click();

  // 削除は確認してから
  await page.goto('./#/settings');
  await page.getByRole('button', { name: 'さくらちゃん（12月11日）を削除' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '削除する' }).click();
  await expect(page.getByRole('list', { name: '登録したお誕生日' })).toHaveCount(0);
});

test('電車パレードを表示しない設定でも、誕生日の日は「おめでとう」の旗を引いて走る。ふつうの日は出ない（Q-A52）', async ({ page }) => {
  await page.goto('./#/settings');
  const paradeSwitch = page.getByRole('switch', { name: '準備OKのときに電車パレードを表示する' });
  await paradeSwitch.click();
  await expect(paradeSwitch).not.toBeChecked();

  // ふつうの日（誕生日の登録なし）は出ない
  await page.goto('./');
  await createReadyList(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('img', { name: /季節の飾り：クリスマス/ })).toBeVisible();
  await expect(sheet.locator('.vehicle')).toHaveCount(0);
  await sheet.getByText('閉じる', { exact: true }).click();

  // 対象日（12/11）が誕生日なら、表示しない設定でも旗つきで走る
  await page.goto('./#/settings');
  await page.getByRole('button', { name: 'お誕生日を登録' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: '名前' }).fill('さくらちゃん');
  await form.getByLabel('月', { exact: true }).selectOption('12');
  await form.getByLabel('日', { exact: true }).selectOption('11');
  await form.getByRole('button', { name: '登録', exact: true }).click();
  await expect(page.getByRole('list', { name: '登録したお誕生日' }).getByText('さくらちゃん')).toBeVisible();

  await page.goto('./');
  await page.getByRole('link', { name: /保育園/ }).click();
  await page.getByRole('button', { name: 'アドバイス' }).click();
  const again = page.getByRole('dialog');
  await expect(again.getByText('あしたは さくらちゃんの おたんじょうび！')).toBeVisible();
  await expect(again.locator('.vehicle')).toHaveCount(1);
  await expect(again.getByText('おめでとう', { exact: true })).toBeVisible();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`走り終えた電車は、次の1台に替わるまでの一瞬も画面の中に戻らない（視差効果を減らす: ${reducedMotion}）`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await createReadyList(page);
    const vehicle = page.getByRole('dialog').locator('.vehicle');
    await expect(vehicle).toHaveCount(1);
    // 走り終えた合図を止めて「次の1台に替わる前」のまま位置を見る
    const box = await vehicle.evaluate(async (el) => {
      window.addEventListener('animationend', (e) => e.stopImmediatePropagation(), true);
      const run = el.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === 'parade-run');
      if (run === undefined) throw new Error('電車が走っていません');
      run.finish();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { left, right } = el.getBoundingClientRect();
      return { connected: el.isConnected, outside: right <= 0 || left >= window.innerWidth };
    });
    expect(box).toEqual({ connected: true, outside: true });
  });
}

test('視差効果を減らす設定で「それでも走らせる」をオフにすると、電車は画面の中に止まって見える', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => localStorage.setItem('mochimono-check:parade-always-run', 'false'));
  await page.reload();
  await createReadyList(page);
  const vehicle = page.getByRole('dialog').locator('.parade--still .vehicle');
  await expect(vehicle).toHaveCount(1);
  await expect(vehicle).toHaveCSS('transform', 'none');
  await expect(vehicle).toBeInViewport();
});
