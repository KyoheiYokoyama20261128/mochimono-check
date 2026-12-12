import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { SEASONAL_PERIODS, seasonalDecorationLabel, seasonalDecorationOf } from './seasonalScene';

const on = (month: number, day: number, year = 2027) => seasonalDecorationOf(LocalDate.of(year, month, day));

describe('seasonalDecorationOf（design-advice.md 5.3b）', () => {
  it.each([
    ['newYear', 1, 1, 1, 7],
    ['hinamatsuri', 3, 1, 3, 3],
    ['sakura', 3, 25, 4, 10],
    ['koinobori', 4, 20, 5, 5],
    ['tanabata', 7, 1, 7, 7],
    ['halloween', 10, 25, 10, 31],
    ['autumnLeaves', 11, 1, 11, 30],
    ['christmas', 12, 1, 12, 25],
  ] as const)('%s は %i/%i〜%i/%i（初日・最終日を含み、前後の日は含まない）', (decoration, fm, fd, tm, td) => {
    const from = LocalDate.of(2027, fm, fd);
    const to = LocalDate.of(2027, tm, td);
    expect(seasonalDecorationOf(from)).toBe(decoration);
    expect(seasonalDecorationOf(to)).toBe(decoration);
    expect(seasonalDecorationOf(from.plusDays(-1))).not.toBe(decoration);
    expect(seasonalDecorationOf(to.plusDays(1))).not.toBe(decoration);
  });

  it('どの期間でもない日は null', () => {
    expect(on(1, 8)).toBeNull();
    expect(on(6, 15)).toBeNull();
    expect(on(12, 26)).toBeNull();
    expect(on(12, 31)).toBeNull();
  });

  it('年によらない（うるう年も同じ）', () => {
    expect(on(12, 11, 2026)).toBe('christmas');
    expect(on(3, 1, 2028)).toBe('hinamatsuri');
  });

  it('期間は重ならない', () => {
    const days: number[] = [];
    for (let d = LocalDate.of(2027, 1, 1); d.year === 2027; d = d.plusDays(1)) {
      const n = SEASONAL_PERIODS.filter((p) => {
        const x = d.month * 100 + d.day;
        return p.from.month * 100 + p.from.day <= x && x <= p.to.month * 100 + p.to.day;
      }).length;
      days.push(n);
    }
    expect(Math.max(...days)).toBe(1);
  });

  it('読み上げの名前', () => {
    expect(seasonalDecorationLabel('koinobori')).toBe('こいのぼり');
    expect(seasonalDecorationLabel('autumnLeaves')).toBe('落ち葉');
  });
});
