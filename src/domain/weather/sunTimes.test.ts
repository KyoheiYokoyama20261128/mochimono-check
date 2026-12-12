import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { sunsetTime } from './sunTimes';

const chofu = { latitude: 35.65, longitude: 139.54 };
/** 国立天文台の「東京」の地点 */
const tokyo = { latitude: 35.6581, longitude: 139.7414 };

/** HH:MM → 0時からの分 */
const minutesOf = (hhmm: string | null) => {
  if (hhmm === null) throw new Error('null');
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

describe('sunsetTime', () => {
  it('調布の 2026-12-02 は 16:29（Open-Meteo が返した値と同じ）', () => {
    expect(sunsetTime(LocalDate.of(2026, 12, 2), chofu, 540)).toBe('16:29');
  });

  it.each<[string, LocalDate, string]>([
    ['元日', LocalDate.of(2026, 1, 1), '16:38'],
    ['春分の頃', LocalDate.of(2026, 3, 20), '17:53'],
    ['夏至', LocalDate.of(2026, 6, 21), '19:00'],
    ['秋分の頃', LocalDate.of(2026, 9, 23), '17:38'],
    ['冬至', LocalDate.of(2026, 12, 22), '16:32'],
  ])('東京の%sは暦の値（%s）と1分以内で合う', (_, date, expected) => {
    expect(Math.abs(minutesOf(sunsetTime(date, tokyo, 540)) - minutesOf(expected))).toBeLessThanOrEqual(1);
  });

  it('西にある調布は東京より少し遅い', () => {
    const date = LocalDate.of(2026, 12, 11);
    expect(minutesOf(sunsetTime(date, chofu, 540))).toBeGreaterThanOrEqual(minutesOf(sunsetTime(date, tokyo, 540)));
  });

  it('地方時のずれを足して HH:MM にする（ロンドンの夏至、夏時間 +60分）', () => {
    expect(Math.abs(minutesOf(sunsetTime(LocalDate.of(2026, 6, 21), { latitude: 51.5, longitude: -0.12 }, 60)) - minutesOf('21:21'))).toBeLessThanOrEqual(1);
  });

  it('白夜・極夜で日が沈まない日は null', () => {
    const svalbard = { latitude: 78.2, longitude: 15.6 };
    expect(sunsetTime(LocalDate.of(2026, 6, 21), svalbard, 120)).toBeNull();
    expect(sunsetTime(LocalDate.of(2026, 12, 21), svalbard, 60)).toBeNull();
  });
});
