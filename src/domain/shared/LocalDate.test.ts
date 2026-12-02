import { describe, expect, it } from 'vitest';
import { LocalDate } from './LocalDate';

describe('LocalDate', () => {
  it('fromDate は端末ローカル（Asia/Tokyo）の日付になる', () => {
    // UTC では 11/27 だが、JST では 11/28 7:30
    const d = LocalDate.fromDate(new Date('2026-11-27T22:30:00.000Z'));
    expect(d.year).toBe(2026);
    expect(d.month).toBe(11);
    expect(d.day).toBe(28);
    expect(d.toString()).toBe('2026-11-28');
  });

  it('23:59 と翌 0:00 は別の日', () => {
    const before = LocalDate.fromDate(new Date('2026-11-28T23:59:59+09:00'));
    const after = LocalDate.fromDate(new Date('2026-11-29T00:00:00+09:00'));
    expect(before.equals(after)).toBe(false);
    expect(before.daysBetween(after)).toBe(1);
  });

  it('同じ日の 0:00 と 23:59 は同じ日', () => {
    const a = LocalDate.fromDate(new Date('2026-11-28T00:00:00+09:00'));
    const b = LocalDate.fromDate(new Date('2026-11-28T23:59:59+09:00'));
    expect(a.equals(b)).toBe(true);
    expect(a.daysBetween(b)).toBe(0);
  });

  it('daysBetween は other - this の日数（負にもなる）', () => {
    const a = LocalDate.of(2026, 11, 28);
    expect(a.daysBetween(LocalDate.of(2026, 11, 25))).toBe(-3);
    expect(a.daysBetween(LocalDate.of(2026, 12, 1))).toBe(3);
  });

  it('daysBetween は月・年・うるう年をまたいでも正しい', () => {
    expect(LocalDate.of(2026, 12, 31).daysBetween(LocalDate.of(2027, 1, 1))).toBe(1);
    expect(LocalDate.of(2028, 2, 28).daysBetween(LocalDate.of(2028, 3, 1))).toBe(2);
    expect(LocalDate.of(2027, 2, 28).daysBetween(LocalDate.of(2027, 3, 1))).toBe(1);
    expect(LocalDate.of(2026, 1, 1).daysBetween(LocalDate.of(2027, 1, 1))).toBe(365);
  });

  it('of は存在しない日付を拒否する', () => {
    expect(() => LocalDate.of(2026, 2, 29)).toThrow(RangeError);
    expect(() => LocalDate.of(2026, 13, 1)).toThrow(RangeError);
    expect(() => LocalDate.of(2026, 4, 31)).toThrow(RangeError);
    expect(() => LocalDate.of(2026, 1, 1.5)).toThrow(RangeError);
    expect(LocalDate.of(2028, 2, 29).toString()).toBe('2028-02-29');
  });

  it('fromDate は Invalid Date を拒否する', () => {
    expect(() => LocalDate.fromDate(new Date('invalid'))).toThrow(RangeError);
  });

  it('equals は値で比較する', () => {
    expect(LocalDate.of(2026, 11, 28).equals(LocalDate.of(2026, 11, 28))).toBe(true);
    expect(LocalDate.of(2026, 11, 28).equals(LocalDate.of(2025, 11, 28))).toBe(false);
  });

  it('parse は YYYY-MM-DD を読み、形式違い・存在しない日付を拒否する', () => {
    expect(LocalDate.parse('2026-12-02').equals(LocalDate.of(2026, 12, 2))).toBe(true);
    expect(() => LocalDate.parse('2026-2-3')).toThrow(RangeError);
    expect(() => LocalDate.parse('2026-02-30')).toThrow(RangeError);
  });

  it('plusDays は月・年をまたぐ', () => {
    expect(LocalDate.of(2026, 12, 31).plusDays(1).toString()).toBe('2027-01-01');
    expect(LocalDate.of(2028, 3, 1).plusDays(-1).toString()).toBe('2028-02-29');
  });

  it('dayOfWeek・isWeekend', () => {
    expect(LocalDate.of(2026, 12, 2).dayOfWeek()).toBe(3); // 水曜
    expect(LocalDate.of(2026, 12, 5).isWeekend()).toBe(true); // 土曜
    expect(LocalDate.of(2026, 12, 6).isWeekend()).toBe(true); // 日曜
    expect(LocalDate.of(2026, 12, 7).isWeekend()).toBe(false);
  });

  it('compareTo は前後を返す', () => {
    expect(LocalDate.of(2026, 1, 1).compareTo(LocalDate.of(2026, 1, 2))).toBeLessThan(0);
    expect(LocalDate.of(2026, 1, 2).compareTo(LocalDate.of(2026, 1, 2))).toBe(0);
  });
});
