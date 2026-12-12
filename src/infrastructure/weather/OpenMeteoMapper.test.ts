import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { mapOpenMeteoResponse, mapOpenMeteoUv, OpenMeteoFormatError } from './OpenMeteoMapper';

const date = LocalDate.of(2026, 12, 2);
const fetchedAt = new Date('2026-12-01T12:00:00Z');
const opts = { date, morning: { from: 7, to: 9 }, evening: { from: 16, to: 18 }, fetchedAt };

/** 自分で作った応答の例（実際の Open-Meteo の形） */
function response(overrides: Record<string, unknown> = {}) {
  const hours = Array.from({ length: 24 }, (_, h) => `2026-12-02T${String(h).padStart(2, '0')}:00`);
  return {
    latitude: 35.65,
    longitude: 139.54,
    timezone: 'Asia/Tokyo',
    daily: {
      time: ['2026-12-02'],
      weather_code: [61],
      temperature_2m_max: [12.3],
      temperature_2m_min: [4.8],
      precipitation_sum: [3.2],
      precipitation_probability_max: [70],
      wind_speed_10m_max: [5.1],
      ...overrides,
    },
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, h) => h),
      precipitation: hours.map((_, h) => (h === 16 ? 1.2 : h === 17 ? 0.4 : 0)),
      weather_code: hours.map((_, h) => (h === 17 ? 63 : h === 16 ? 61 : 1)),
    },
  };
}

describe('mapOpenMeteoResponse', () => {
  it('日の値と時間帯（気温は平均・降水は合計・天気は一番悪い）', () => {
    const f = mapOpenMeteoResponse(response(), opts);
    expect(f.weatherCode).toBe(61);
    expect(f.tempMax).toBe(12.3);
    expect(f.tempMin).toBe(4.8);
    expect(f.precipitationProbabilityMax).toBe(70);
    expect(f.morning).toEqual({ temp: 7.5, precipitation: 0, weatherCode: 1 });
    expect(f.evening).toEqual({ temp: 16.5, precipitation: 1.6, weatherCode: 61 });
    expect(f.fetchedAt).toEqual(fetchedAt);
    expect(f.date.equals(date)).toBe(true);
  });

  it('降水確率が null・欠けていても失敗にしない', () => {
    expect(mapOpenMeteoResponse(response({ precipitation_probability_max: [null] }), opts).precipitationProbabilityMax).toBeNull();
    const r = response();
    delete (r.daily as Record<string, unknown>).precipitation_probability_max;
    expect(mapOpenMeteoResponse(r, opts).precipitationProbabilityMax).toBeNull();
  });

  it('hourly が無ければ時間帯は null', () => {
    const r: Record<string, unknown> = response();
    delete r.hourly;
    const f = mapOpenMeteoResponse(r, opts);
    expect(f.morning).toBeNull();
    expect(f.evening).toBeNull();
  });

  it.each([
    ['最高気温が null', { temperature_2m_max: [null] }],
    ['天気コードが無い', { weather_code: undefined }],
    ['対象日が無い', { time: ['2026-12-03'] }],
  ])('%s は OpenMeteoFormatError', (_, o) => {
    expect(() => mapOpenMeteoResponse(response(o), opts)).toThrow(OpenMeteoFormatError);
  });

  it('daily が無い応答', () => {
    expect(() => mapOpenMeteoResponse({ error: true, reason: 'x' }, opts)).toThrow(OpenMeteoFormatError);
  });
});

describe('mapOpenMeteoUv（Q-A44）', () => {
  const uv = (daily: Record<string, unknown>) => ({ daily: { time: ['2026-12-02'], ...daily } });

  it('UV 指数（小数1桁）', () => {
    expect(mapOpenMeteoUv(uv({ uv_index_max: [3.25] }), date)).toBe(3.3);
    expect(mapOpenMeteoUv(uv({ uv_index_max: [0] }), date)).toBe(0);
  });

  it.each<[string, unknown]>([
    ['daily が無い', {}],
    ['JSON でない値', 'x'],
    ['対象日が無い', { daily: { time: ['2026-12-03'], uv_index_max: [3] } }],
    ['UV が無い（JMA に UV が無いときなど）', { daily: { time: ['2026-12-02'] } }],
    ['UV が null', { daily: { time: ['2026-12-02'], uv_index_max: [null] } }],
    ['負の UV', { daily: { time: ['2026-12-02'], uv_index_max: [-1] } }],
    ['数でない', { daily: { time: ['2026-12-02'], uv_index_max: ['5'] } }],
  ])('%s → null（失敗にしない）', (_, json) => {
    expect(mapOpenMeteoUv(json, date)).toBeNull();
  });
});

describe('mapOpenMeteoResponse の sun（Q-A44）', () => {
  it('sun を渡せば入れ、省けば null', () => {
    const f = mapOpenMeteoResponse(response(), { ...opts, sun: { uvIndexMax: 1.2, sunset: '16:29' } });
    expect([f.uvIndexMax, f.sunset]).toEqual([1.2, '16:29']);
    const g = mapOpenMeteoResponse(response(), opts);
    expect([g.uvIndexMax, g.sunset]).toEqual([null, null]);
  });
});
