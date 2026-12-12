import type { Page, Route } from '@playwright/test';

/**
 * 通しのテストの共通の準備（design.md 7.1）。
 * - 時刻: 2026-12-10(木) 20:00（日本時間）に固定する。12時以降なので対象日は明日 12/11(金)（お休みの日ではない）
 * - 通信: Open-Meteo は決まった予報を返し、holidays-jp は空の一覧を返す。ほかの外部への通信は止める
 *   （テストで外部のサービスに接続しない。CLAUDE.md）
 */
export const NOW = new Date('2026-12-10T20:00:00+09:00');

export async function setUp(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.route(
    (url) => url.hostname !== 'localhost',
    (route) => fulfillExternal(route),
  );
}

function fulfillExternal(route: Route): Promise<void> {
  const url = new URL(route.request().url());
  if (url.hostname === 'api.open-meteo.com') return route.fulfill({ json: forecastFor(url.searchParams.get('start_date') ?? '') });
  if (url.hostname === 'holidays-jp.github.io') return route.fulfill({ json: {} });
  return route.abort();
}

/** 予報（晴れ、最高 12℃・最低 3℃、雨なし）。UV・日の入りのリクエストにも同じ形で答える */
function forecastFor(date: string) {
  const hours = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
  return {
    daily: {
      time: [date],
      weather_code: [1],
      temperature_2m_max: [12],
      temperature_2m_min: [3],
      precipitation_sum: [0],
      precipitation_probability_max: [10],
      wind_speed_10m_max: [3],
      uv_index_max: [2],
      sunset: [`${date}T16:29`],
    },
    hourly: {
      time: hours,
      temperature_2m: hours.map(() => 8),
      precipitation: hours.map(() => 0),
      weather_code: hours.map(() => 1),
    },
  };
}
