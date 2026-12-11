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

function gateway(fetchFn: typeof fetch, timeoutMs?: number) {
  return new OpenMeteoWeatherGateway({
    clock: new FixedClock(new Date('2026-12-01T12:00:00Z')),
    timezone: 'Asia/Tokyo',
    morning: { from: 7, to: 9 },
    evening: { from: 16, to: 18 },
    fetch: fetchFn,
    timeoutMs,
  });
}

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

  it('タイムアウトで中止する', async () => {
    const fetchFn = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    await expect(gateway(fetchFn as unknown as typeof fetch, 10).fetchDaily(location, date)).rejects.toBeInstanceOf(
      WeatherUnavailableError,
    );
  });
});
