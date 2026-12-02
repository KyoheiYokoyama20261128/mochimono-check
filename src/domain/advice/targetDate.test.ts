import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { adviceTargetDate, isDayOff, weekdayText } from './targetDate';

// TZ=Asia/Tokyo 固定
const at = (s: string) => new Date(`${s}+09:00`);

describe('adviceTargetDate', () => {
  it.each([
    ['2026-12-01T00:00:00', '2026-12-01', 'today'],
    ['2026-12-01T11:59:59', '2026-12-01', 'today'],
    ['2026-12-01T12:00:00', '2026-12-02', 'tomorrow'],
    ['2026-12-01T23:59:59', '2026-12-02', 'tomorrow'],
    ['2026-11-30T15:00:00', '2026-12-01', 'tomorrow'],
    ['2026-12-31T20:00:00', '2027-01-01', 'tomorrow'],
  ])('%s → %s (%s)', (now, date, label) => {
    const t = adviceTargetDate(at(now), 12);
    expect(t.date.toString()).toBe(date);
    expect(t.dayLabel).toBe(label);
  });
});

describe('isDayOff', () => {
  const sat = LocalDate.of(2026, 12, 5);
  const wed = LocalDate.of(2026, 12, 2);
  it('土日で情報なし・設定オンならお休み', () => {
    expect(isDayOff(sat, 0, true)).toBe(true);
  });
  it('土日でも情報があれば普通の日', () => {
    expect(isDayOff(sat, 1, true)).toBe(false);
  });
  it('設定オフのリストは土日でも普通の日', () => {
    expect(isDayOff(sat, 0, false)).toBe(false);
  });
  it('平日（祝日を含む）は普通の日', () => {
    expect(isDayOff(wed, 0, true)).toBe(false);
  });
});

it('weekdayText', () => {
  expect(weekdayText(LocalDate.of(2026, 12, 2))).toBe('水');
});
