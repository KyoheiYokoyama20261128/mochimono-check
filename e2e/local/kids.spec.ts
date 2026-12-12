import { expect, test, type Locator, type Page } from '@playwright/test';
import { setUp } from '../support';

/** 子どもモード（design.md 5.14）。使うかは設定（世帯で共有）、入るのはその端末だけ */

test.beforeEach(async ({ page }) => {
  // 読み上げは偽物の音声合成に記録する（端末の声は使わない）
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    class FakeUtterance {
      lang = '';
      rate = 1;
      voice = null;
      constructor(readonly text: string) {}
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak: (u: FakeUtterance) => spoken.push(u.text), cancel: () => undefined, getVoices: () => [] },
    });
  });
  await setUp(page);
  await page.goto('./');
});

async function createList(page: Page) {
  await page.getByRole('button', { name: /リストを作成/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('保育園');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await page.getByRole('button', { name: /持ち物を追加/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: /名前/ }).fill('連絡帳');
  await sheet.getByRole('button', { name: '追加', exact: true }).click();
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: '完了' }).click();
}

async function hold(page: Page, target: Locator, ms: number) {
  const box = await target.boundingBox();
  if (box === null) throw new Error('ボタンが見えません');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('設定で使わないうちは［子どもモード］ボタンを出さない', async ({ page }) => {
  await createList(page);
  await expect(page.getByRole('region', { name: '操作' }).getByRole('button', { name: 'リセット' })).toBeVisible();
  await expect(page.getByRole('button', { name: '子どもモード' })).toHaveCount(0);
});

test('子どもモードを使う → ［子どもモード］で編集・リセットが消え、タップで読み上げる。［おとな］の2秒長押しで戻る', async ({ page }) => {
  await page.goto('./#/settings');
  await page.getByRole('switch', { name: '子どもモードを使う' }).check();
  await expect(page.getByRole('switch', { name: '子どもモードを使う' })).toBeChecked();
  await page.goto('./');
  await createList(page);

  await page.getByRole('region', { name: '操作' }).getByRole('button', { name: '子どもモード' }).click();
  await expect(page.getByRole('region', { name: '操作' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '一覧' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'リストの設定' })).toHaveCount(0);
  const exit = page.getByRole('button', { name: /おとなの表示に戻る/ });
  await expect(exit).toBeVisible();

  await page.getByRole('checkbox', { name: /^連絡帳/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toEqual(['連絡帳']);
  await expect(page.getByText('準備OK')).toBeVisible();
  // 準備OKのシートは開く（「持ち物に追加」は出さない）
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByText('閉じる', { exact: true }).click();

  // 再読み込みしても子どもモードのまま
  await page.reload();
  await expect(exit).toBeVisible();

  // 途中で離したら戻らない
  await hold(page, exit, 500);
  await expect(exit).toBeVisible();
  await hold(page, exit, 2300);
  await expect(page.getByRole('region', { name: '操作' }).getByRole('button', { name: 'リセット' })).toBeVisible();
  await expect(page.getByRole('button', { name: '一覧' })).toBeVisible();
});
