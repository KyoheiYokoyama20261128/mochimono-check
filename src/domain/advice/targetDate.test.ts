import { describe, expect, it } from 'vitest';
import { HolidayTable } from '../shared/japaneseHolidays';
import { LocalDate } from '../shared/LocalDate';
import {
  adviceTargetDate,
  dayLabelText,
  isDayOff,
  isYearEndHolidays,
  MAX_DAYS_OFF_TO_SKIP,
  skipDaysOff,
  targetDateStartsAt,
  targetDateStartTime,
  weekdayText,
} from './targetDate';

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

describe('targetDateStartsAt', () => {
  it('前の日の切り替え時刻から対象日になる（月初・年初は前の月・年へ）', () => {
    const cases: [string, string][] = [
      ['2026-12-07', '2026-12-06'],
      ['2026-12-01', '2026-11-30'],
      ['2027-01-01', '2026-12-31'],
    ];
    for (const [date, start] of cases) {
      const s = targetDateStartsAt(LocalDate.parse(date), 12);
      expect(s.date.toString()).toBe(start);
      expect(s.hour).toBe(12);
    }
  });

  it('adviceTargetDate と食い違わない（出はじめる時刻の1秒前は前の日、その時刻からその日が対象日）', () => {
    const date = LocalDate.parse('2026-12-07');
    for (const hour of [0, 6, 12, 23]) {
      const s = targetDateStartsAt(date, hour);
      const start = new Date(s.date.year, s.date.month - 1, s.date.day, s.hour);
      expect(adviceTargetDate(start, hour).date.equals(date)).toBe(true);
      expect(adviceTargetDate(new Date(start.getTime() - 1000), hour).date.equals(date)).toBe(false);
    }
  });

  it('切り替え時刻が 24 以上（いつも今日）ならその日の 0 時', () => {
    const s = targetDateStartsAt(LocalDate.parse('2026-12-07'), 24);
    expect(s.date.toString()).toBe('2026-12-07');
    expect(s.hour).toBe(0);
    expect(adviceTargetDate(new Date(2026, 11, 7, 0), 24).date.toString()).toBe('2026-12-07');
  });
});

describe('targetDateStartTime（design.md 5.16）', () => {
  it('前の日の切り替え時刻の日時（端末ローカル）', () => {
    expect(targetDateStartTime(LocalDate.parse('2026-12-11'), 12)).toEqual(at('2026-12-10T12:00:00'));
    expect(targetDateStartTime(LocalDate.parse('2027-01-01'), 12)).toEqual(at('2026-12-31T12:00:00'));
  });

  it('adviceTargetDate と食い違わない（その時刻からその日が対象日、1ミリ秒前は前の日）', () => {
    const date = LocalDate.parse('2026-12-11');
    const start = targetDateStartTime(date, 12);
    expect(adviceTargetDate(start, 12).date.equals(date)).toBe(true);
    expect(adviceTargetDate(new Date(start.getTime() - 1), 12).date.toString()).toBe('2026-12-10');
  });

  it('切り替え時刻が 24 以上ならその日の 0 時', () => {
    expect(targetDateStartTime(LocalDate.parse('2026-12-11'), 24)).toEqual(at('2026-12-11T00:00:00'));
  });
});

describe('isDayOff', () => {
  const sat = LocalDate.of(2026, 12, 5);
  const wed = LocalDate.of(2026, 12, 2);
  const on = { weekendAndHolidays: true, yearEnd: true };
  const noYearEnd = { weekendAndHolidays: true, yearEnd: false };
  const off = { weekendAndHolidays: false, yearEnd: true };
  it('土日で情報なし・設定オンならお休み', () => {
    expect(isDayOff(sat, 0, on)).toBe(true);
  });
  it('土日でも情報があれば普通の日', () => {
    expect(isDayOff(sat, 1, on)).toBe(false);
  });
  it('設定オフのリストは土日でも普通の日', () => {
    expect(isDayOff(sat, 0, off)).toBe(false);
  });
  it('平日は普通の日', () => {
    expect(isDayOff(wed, 0, on)).toBe(false);
  });
  it('平日の祝日（情報なし）もお休み。情報があれば普通の日', () => {
    const holiday = LocalDate.of(2026, 11, 23); // 勤労感謝の日（月）
    expect(isDayOff(holiday, 0, on)).toBe(true);
    expect(isDayOff(holiday, 1, on)).toBe(false);
    expect(isDayOff(holiday, 0, off)).toBe(false);
  });
  it('年末年始の平日（Q-A39）: 年末年始の設定がオンならお休み、オフなら普通の日', () => {
    const dec29 = LocalDate.of(2026, 12, 29); // 火
    expect(isDayOff(dec29, 0, on)).toBe(true);
    expect(isDayOff(dec29, 0, noYearEnd)).toBe(false);
    expect(isDayOff(dec29, 1, on)).toBe(false);
    // 土日祝日がオフのリストには効かない
    expect(isDayOff(dec29, 0, off)).toBe(false);
  });
  it('祝日の一覧（Q-A44）があればその年は一覧で判定する', () => {
    // 2026 年の一覧に、計算では出ない日（仮の祝日 12/2 水）を入れ、勤労感謝の日を外す
    const table = HolidayTable.of([LocalDate.of(2026, 1, 1), wed]);
    expect(isDayOff(wed, 0, on, table)).toBe(true);
    expect(isDayOff(wed, 0, on)).toBe(false);
    expect(isDayOff(LocalDate.of(2026, 11, 23), 0, on, table)).toBe(false);
    // 土日は一覧に関係なくお休み
    expect(isDayOff(sat, 0, on, table)).toBe(true);
  });
});

describe('isYearEndHolidays', () => {
  it.each([
    ['2026-12-28', false],
    ['2026-12-29', true],
    ['2026-12-31', true],
    ['2027-01-01', true],
    ['2027-01-03', true],
    ['2027-01-04', false],
  ])('%s → %s', (d, expected) => {
    expect(isYearEndHolidays(LocalDate.parse(d))).toBe(expected);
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
