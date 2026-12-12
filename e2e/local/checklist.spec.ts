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

test('チェック画面を開いた時点で天気を先に取っておき、準備OKのときは取り直さない（design-advice.md 3.5）', async ({ page }) => {
  const forecasts: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname === 'api.open-meteo.com' && url.searchParams.get('models') === 'jma_seamless') {
      forecasts.push(url.searchParams.get('start_date') ?? '');
    }
  });
  await createList(page, '保育園', ['着替え']);
  await expect.poll(() => forecasts).toEqual(['2026-12-11']);

  await row(page, '着替え').click();
  await expect(page.getByRole('dialog').getByText(/天気データ：Open-Meteo/)).toBeVisible();
  expect(forecasts).toEqual(['2026-12-11']);
});

test('天気が取れないときは理由を小さく出し、「もう一度」で取り直せる', async ({ page }) => {
  let fail = true;
  await page.route(
    (url) => url.hostname === 'api.open-meteo.com',
    (route) => (fail ? route.fulfill({ status: 503, json: {} }) : route.fallback()),
  );
  await createList(page, '保育園', ['着替え']);
  await row(page, '着替え').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('天気を取得できませんでした')).toBeVisible();
  await expect(sheet.getByText('理由: 天気のサーバーがエラーを返しました（503）')).toBeVisible();

  fail = false;
  await sheet.getByRole('button', { name: 'もう一度' }).click();
  await expect(sheet.getByText(/天気データ：Open-Meteo/)).toBeVisible();
  await expect(sheet.getByText('天気を取得できませんでした')).toHaveCount(0);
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

test('前の晩の準備は次の日の朝まで準備OK。12時を過ぎると「前回の準備のままです」になり、そこからリセットして始められる（design.md 5.16）', async ({ page }) => {
  await createList(page, '保育園', ['着替え', '連絡帳']);
  await row(page, '着替え').click();
  await row(page, '連絡帳').click();
  await expect(page.getByText('準備OK')).toBeVisible();
  await page.getByRole('dialog').getByText('閉じる', { exact: true }).click();

  // 次の日 12/11(金) 7:30。対象日は今日 12/11 で、前の晩の準備と同じ回
  await page.clock.setFixedTime(new Date('2026-12-11T07:30:00+09:00'));
  await page.reload();
  await expect(page.getByText('準備OK')).toBeVisible();
  await expect(page.getByRole('button', { name: 'アドバイス' })).toBeVisible();
  await expect(page.getByText('前回の準備のままです')).toHaveCount(0);

  // 12/11(金) 19:00。対象日は明日 12/12 なので、前の晩のチェックは前回の準備
  await page.clock.setFixedTime(new Date('2026-12-11T19:00:00+09:00'));
  await page.reload();
  await expect(page.getByText('前回の準備のままです')).toBeVisible();
  await expect(page.getByText('12/11(金) の分のチェックが残っています')).toBeVisible();
  await expect(page.getByText('準備OK')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'アドバイス' })).toHaveCount(0);
  // チェックは外さない（自動でリセットしない）
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: /一覧/ }).click();
  const card = page.getByRole('link', { name: /保育園/ });
  await expect(card).toContainText('前回のまま');
  await expect(card).not.toContainText('準備OK');
  await card.click();

  // 今までどおり確認ダイアログを出してからリセットする
  await page.getByRole('button', { name: 'リセットして準備を始める' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リセット' }).click();
  await expect(row(page, '着替え')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('前回の準備のままです')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeVisible();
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
