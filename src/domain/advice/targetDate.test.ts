import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { adviceTargetDate, dayLabelText, isDayOff, MAX_DAYS_OFF_TO_SKIP, skipDaysOff, weekdayText } from './targetDate';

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
  it('平日は普通の日', () => {
    expect(isDayOff(wed, 0, true)).toBe(false);
  });
  it('平日の祝日（情報なし）もお休み。情報があれば普通の日', () => {
    const holiday = LocalDate.of(2026, 11, 23); // 勤労感謝の日（月）
    expect(isDayOff(holiday, 0, true)).toBe(true);
    expect(isDayOff(holiday, 1, true)).toBe(false);
    expect(isDayOff(holiday, 0, false)).toBe(false);
  });
});

describe('skipDaysOff', () => {
  const base = { date: LocalDate.of(2026, 12, 5), dayLabel: 'tomorrow' as const };
  const offUntil = (last: string) => async (d: LocalDate) => ({ off: d.toString() <= last, value: d.toString() });

  it('基準の日がお休みでなければそのまま', async () => {
    expect(await skipDaysOff(base, offUntil('2026-12-04'))).toEqual({ ...base, isDayOff: false, value: '2026-12-05' });
  });
  it('お休みの日を飛ばして、最初の普通の日を「お休み明け」にする', async () => {
    const r = await skipDaysOff(base, offUntil('2026-12-06'));
    expect([r.date.toString(), r.dayLabel, r.isDayOff, r.value]).toEqual(['2026-12-07', 'afterDayOff', false, '2026-12-07']);
  });
  it('上限まで飛ばせる', async () => {
    const r = await skipDaysOff(base, offUntil(base.date.plusDays(MAX_DAYS_OFF_TO_SKIP - 1).toString()));
    expect(r.date.toString()).toBe(base.date.plusDays(MAX_DAYS_OFF_TO_SKIP).toString());
  });
  it('上限を超えてお休みが続くなら基準の日のまま、お休みの日として返す', async () => {
    const r = await skipDaysOff(base, async (d) => ({ off: true, value: d.toString() }));
    expect([r.date.toString(), r.dayLabel, r.isDayOff, r.value]).toEqual(['2026-12-05', 'tomorrow', true, '2026-12-05']);
  });
});

it('dayLabelText', () => {
  expect(['today', 'tomorrow', 'afterDayOff'].map((l) => dayLabelText(l as 'today'))).toEqual(['今日', '明日', 'お休み明け']);
});

it('weekdayText', () => {
  expect(weekdayText(LocalDate.of(2026, 12, 2))).toBe('水');
});
