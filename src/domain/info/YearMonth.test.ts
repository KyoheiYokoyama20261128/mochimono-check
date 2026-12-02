import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { LocalDate } from '../shared/LocalDate';
import { YearMonth, YearMonthRange } from './YearMonth';

describe('YearMonth', () => {
  it('"YYYY-MM" の往復', () => {
    expect(YearMonth.parse('2026-04').toString()).toBe('2026-04');
    expect(() => YearMonth.parse('2026-13')).toThrow(ValidationError);
    expect(() => YearMonth.parse('2026-4')).toThrow(ValidationError);
  });

  it('月の足し引きは年をまたぐ', () => {
    expect(YearMonth.of(2026, 12).plusMonths(1).toString()).toBe('2027-01');
    expect(YearMonth.of(2027, 1).plusMonths(-13).toString()).toBe('2025-12');
    expect(YearMonth.of(2026, 4).monthsUntil(YearMonth.of(2027, 3))).toBe(11);
  });
});

describe('YearMonthRange', () => {
  const fy = YearMonthRange.fiscalYear(2026);

  it('年度は4月〜翌3月で12か月', () => {
    expect(fy.from.toString()).toBe('2026-04');
    expect(fy.to.toString()).toBe('2027-03');
    expect(fy.months).toBe(12);
    expect(YearMonthRange.fiscalYearOf(LocalDate.of(2027, 2, 1)).equals(fy)).toBe(true);
    expect(YearMonthRange.fiscalYearOf(LocalDate.of(2026, 4, 1)).equals(fy)).toBe(true);
  });

  it('始まりが後・13か月以上は不正', () => {
    expect(() => YearMonthRange.of(YearMonth.of(2026, 5), YearMonth.of(2026, 4))).toThrow(ValidationError);
    expect(() => YearMonthRange.of(YearMonth.of(2026, 4), YearMonth.of(2027, 4))).toThrow(ValidationError);
  });

  it('contains は両端を含む', () => {
    expect(fy.contains(LocalDate.of(2026, 4, 1))).toBe(true);
    expect(fy.contains(LocalDate.of(2027, 3, 31))).toBe(true);
    expect(fy.contains(LocalDate.of(2027, 4, 1))).toBe(false);
    expect(fy.contains(YearMonth.of(2026, 3))).toBe(false);
  });

  it('resolveDate: 1か月・年度（1〜3月は翌年）・範囲外・存在しない日付', () => {
    expect(YearMonthRange.month(YearMonth.of(2026, 12)).resolveDate(12, 2)?.toString()).toBe('2026-12-02');
    expect(fy.resolveDate(1, 15)?.toString()).toBe('2027-01-15');
    expect(fy.resolveDate(5, 5)?.toString()).toBe('2026-05-05');
    expect(YearMonthRange.month(YearMonth.of(2026, 12)).resolveDate(11, 30)).toBeNull();
    expect(fy.resolveDate(2, 30)).toBeNull();
    expect(fy.resolveDate(2, 29)).toBeNull(); // 2027年はうるう年でない
  });
});
