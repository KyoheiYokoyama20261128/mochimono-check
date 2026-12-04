import { describe, expect, it } from 'vitest';
import { LocalDate } from './LocalDate';
import { isJapaneseHoliday } from './japaneseHolidays';

/** その年の祝日をすべて列挙する */
function holidaysOf(year: number): string[] {
  const out: string[] = [];
  for (let d = LocalDate.of(year, 1, 1); d.year === year; d = d.plusDays(1)) {
    if (isJapaneseHoliday(d)) out.push(d.toString().slice(5));
  }
  return out;
}

describe('isJapaneseHoliday', () => {
  it('2026 年（5/6 振替休日・9/22 国民の休日）', () => {
    expect(holidaysOf(2026)).toEqual([
      '01-01', '01-12', '02-11', '02-23', '03-20', '04-29', '05-03', '05-04', '05-05', '05-06',
      '07-20', '08-11', '09-21', '09-22', '09-23', '10-12', '11-03', '11-23',
    ]);
  });

  it('2027 年（3/22 振替休日）', () => {
    expect(holidaysOf(2027)).toEqual([
      '01-01', '01-11', '02-11', '02-23', '03-21', '03-22', '04-29', '05-03', '05-04', '05-05',
      '07-19', '08-11', '09-20', '09-23', '10-11', '11-03', '11-23',
    ]);
  });

  it('2025 年（2/24・5/6・11/24 振替休日）', () => {
    expect(holidaysOf(2025)).toEqual([
      '01-01', '01-13', '02-11', '02-23', '02-24', '03-20', '04-29', '05-03', '05-04', '05-05', '05-06',
      '07-21', '08-11', '09-15', '09-23', '10-13', '11-03', '11-23', '11-24',
    ]);
  });

  it('普通の平日・土日は祝日ではない', () => {
    expect(isJapaneseHoliday(LocalDate.of(2026, 12, 4))).toBe(false);
    expect(isJapaneseHoliday(LocalDate.of(2026, 12, 5))).toBe(false);
  });
});
