import { describe, expect, it, vi } from 'vitest';
import { WeatherUnavailableError } from '../../application/advice/WeatherGateway';
import { LocalDate } from '../../domain/shared/LocalDate';
import { FixedClock } from '../../testing/fakes';
import { openMeteoSunUrl, openMeteoUrl, OpenMeteoWeatherGateway } from './OpenMeteoWeatherGateway';

const date = LocalDate.of(2026, 12, 2);
const location = { latitude: 35.6506, longitude: 139.5407 };
const body = {
  daily: {
    time: ['2026-12-02'],
    weather_code: [1],
    temperature_2m_max: [12],
    temperature_2m_min: [5],
    precipitation_sum: [0],
    precipitation_probability_max: [10],
    wind_speed_10m_max: [3],
  },
};

const silent = { warn: () => {} };

function gateway(
  fetchFn: typeof fetch,
  timeoutMs?: number,
  extra: { sunGraceMs?: number; logger?: Pick<Console, 'warn'> } = {},
) {
  return new OpenMeteoWeatherGateway({
    clock: new FixedClock(new Date('2026-12-01T12:00:00Z')),
    timezone: 'Asia/Tokyo',
    morning: { from: 7, to: 9 },
    evening: { from: 16, to: 18 },
    fetch: fetchFn,
    timeoutMs,
    logger: silent,
    ...extra,
  });
}

/** signal で中止されるまで返らない fetch。中止されたら reject。中止されたかを記録する */
function hanging(record?: { aborted: boolean }) {
  return (_: unknown, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => {
        if (record) record.aborted = true;
        reject(new DOMException('aborted', 'AbortError'));
      }),
    );
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('openMeteoUrl', () => {
  it('緯度経度を小数2桁に丸め、JMA モデル・対象日だけを指定する', () => {
    const url = new URL(openMeteoUrl(location, date, 'Asia/Tokyo'));
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('35.65');
    expect(url.searchParams.get('longitude')).toBe('139.54');
    expect(url.searchParams.get('models')).toBe('jma_seamless');
    expect(url.searchParams.get('timezone')).toBe('Asia/Tokyo');
    expect(url.searchParams.get('start_date')).toBe('2026-12-02');
    expect(url.searchParams.get('end_date')).toBe('2026-12-02');
  });

  it('風速は m/s で受け取る（既定の km/h ではなく。Q-A33）', () => {
    const url = new URL(openMeteoUrl(location, date, 'Asia/Tokyo'));
    expect(url.searchParams.get('wind_speed_unit')).toBe('ms');
  });
});

describe('openMeteoSunUrl（Q-A44）', () => {
  it('UV 指数・日の入りだけを、モデルを指定せずに取る', () => {
    const url = new URL(openMeteoSunUrl(location, date, 'Asia/Tokyo'));
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('35.65');
    expect(url.searchParams.get('longitude')).toBe('139.54');
    expect(url.searchParams.get('models')).toBeNull();
    expect(url.searchParams.get('daily')).toBe('uv_index_max,sunset');
    expect(url.searchParams.get('hourly')).toBeNull();
    expect(url.searchParams.get('start_date')).toBe('2026-12-02');
    expect(url.searchParams.get('end_date')).toBe('2026-12-02');
  });
});

const sunBody = { daily: { time: ['2026-12-02'], uv_index_max: [2.35], sunset: ['2026-12-02T16:29'] } };

/** URL ごとに応答を変える偽の fetch（sun は UV・日の入りのリクエスト） */
function routed(main: () => Promise<Response>, sun: () => Promise<Response>) {
  return vi.fn(async (input: RequestInfo | URL) => (String(input).includes('uv_index_max') ? sun() : main()));
}

describe('OpenMeteoWeatherGateway（fetch は偽物。実際には接続しない）', () => {
  it('応答を DailyForecast にする', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    const f = await gateway(fetchFn as unknown as typeof fetch).fetchDaily(location, date);
    expect(f.tempMax).toBe(12);
    expect(f.fetchedAt.toISOString()).toBe('2026-12-01T12:00:00.000Z');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('UV 指数・日の入りを別のリクエストで取って入れる（Q-A44）', async () => {
    const fetchFn = routed(
      async () => new Response(JSON.stringify(body), { status: 200 }),
      async () => new Response(JSON.stringify(sunBody), { status: 200 }),
    );
    const f = await gateway(fetchFn as unknown as typeof fetch).fetchDaily(location, date);
    expect(f.uvIndexMax).toBe(2.4);
    expect(f.sunset).toBe('16:29');
  });

  it.each([
    ['HTTP エラー', async () => new Response('{}', { status: 500 })],
    ['通信エラー', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['JSON でない', async () => new Response('<html>', { status: 200 })],
  ])('UV・日の入りが %s でも天気は取れる（null）', async (_, sun) => {
    const fetchFn = routed(async () => new Response(JSON.stringify(body), { status: 200 }), sun);
    const f = await gateway(fetchFn as unknown as typeof fetch).fetchDaily(location, date);
    expect(f.tempMax).toBe(12);
    expect(f.uvIndexMax).toBeNull();
    expect(f.sunset).toBeNull();
  });

  it.each([
    ['HTTP エラー', async () => new Response('{}', { status: 500 })],
    ['通信エラー', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['JSON でない', async () => new Response('<html>', { status: 200 })],
    ['形が違う', async () => new Response('{"daily":{}}', { status: 200 })],
  ])('%s は WeatherUnavailableError', async (_, impl) => {
    await expect(gateway(impl as unknown as typeof fetch).fetchDaily(location, date)).rejects.toBeInstanceOf(
      WeatherUnavailableError,
    );
  });

  it('天気本体は専用の制限時間を持つ: UV・日の入りが返らなくても、天気が届けば少し待って null で返す', async () => {
    const sun = { aborted: false };
    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('uv_index_max') ? hanging(sun)(input, init) : Promise.resolve(new Response(JSON.stringify(body), { status: 200 })),
    );
    const started = Date.now();
    const f = await gateway(fetchFn as unknown as typeof fetch, 5_000, { sunGraceMs: 20 }).fetchDaily(location, date);
    expect(f.tempMax).toBe(12);
    expect(f.uvIndexMax).toBeNull();
    expect(sun.aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('UV・日の入りが待つ時間内に届けば使う（天気本体より遅くても）', async () => {
    const fetchFn = routed(
      async () => new Response(JSON.stringify(body), { status: 200 }),
      async () => {
        await delay(10);
        return new Response(JSON.stringify(sunBody), { status: 200 });
      },
    );
    const f = await gateway(fetchFn as unknown as typeof fetch, 5_000, { sunGraceMs: 500 }).fetchDaily(location, date);
    expect(f.sunset).toBe('16:29');
  });

  it('天気本体が遅くても、UV・日の入りの待ち時間では打ち切らない（制限時間までは待つ）', async () => {
    const fetchFn = routed(
      async () => {
        await delay(60);
        return new Response(JSON.stringify(body), { status: 200 });
      },
      async () => new Response(JSON.stringify(sunBody), { status: 200 }),
    );
    const f = await gateway(fetchFn as unknown as typeof fetch, 5_000, { sunGraceMs: 10 }).fetchDaily(location, date);
    expect([f.tempMax, f.uvIndexMax]).toEqual([12, 2.4]);
  });

  it('天気本体が失敗したら UV・日の入りも中止する', async () => {
    const sun = { aborted: false };
    const fetchFn = (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('uv_index_max') ? hanging(sun)(input, init) : Promise.resolve(new Response('{}', { status: 500 }));
    await expect(gateway(fetchFn as unknown as typeof fetch).fetchDaily(location, date)).rejects.toBeInstanceOf(WeatherUnavailableError);
    expect(sun.aborted).toBe(true);
  });

  it.each<[string, (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, string]>([
    ['時間切れ', hanging(), 'timeout'],
    ['HTTP エラー', async () => new Response('{}', { status: 503 }), 'http 503'],
    ['通信エラー', async () => Promise.reject(new TypeError('Load failed')), 'network'],
    ['JSON でない', async () => new Response('<html>', { status: 200 }), 'format'],
    ['形が違う', async () => new Response('{"daily":{}}', { status: 200 }), 'format'],
    ['値が不正', async () => new Response(JSON.stringify({ daily: { ...body.daily, precipitation_sum: [-1] } }), { status: 200 }), 'format'],
  ])('%s: 失敗の種類を開発者向けに残す（中身は出さない）', async (_, impl, kind) => {
    const logger = { warn: vi.fn() };
    const fetchFn = (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('uv_index_max') ? Promise.resolve(new Response('{}', { status: 200 })) : impl(input, init);
    await expect(gateway(fetchFn as unknown as typeof fetch, 10, { logger }).fetchDaily(location, date)).rejects.toBeInstanceOf(
      WeatherUnavailableError,
    );
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(`[mochimono-check] 天気を取得できませんでした: ${kind}`);
  });

  it('タイムアウトで中止する', async () => {
    const fetchFn = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    await expect(gateway(fetchFn as unknown as typeof fetch, 10).fetchDaily(location, date)).rejects.toBeInstanceOf(
      WeatherUnavailableError,
    );
  });
});
