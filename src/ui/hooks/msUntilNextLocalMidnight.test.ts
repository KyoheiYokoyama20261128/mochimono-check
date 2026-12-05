import { describe, expect, it } from 'vitest';
import { msUntilNextDayBoundary, msUntilNextLocalHour, msUntilNextLocalMidnight } from './msUntilNextLocalMidnight';

// テストは TZ=Asia/Tokyo で実行される
describe('msUntilNextLocalMidnight', () => {
  it('23:59:00 からは 60 秒', () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 28, 23, 59, 0))).toBe(60_000);
  });

  it('0:00 ちょうどからは 24 時間', () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 28, 0, 0, 0))).toBe(24 * 60 * 60 * 1000);
  });

  it('月末・年末もまたぐ', () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 12, 0, 0))).toBe(12 * 60 * 60 * 1000);
  });

  it('端末ローカル（JST）の0時で区切る（UTC の0時ではない）', () => {
    // 2026-11-28T14:30Z = JST 23:30
    expect(msUntilNextLocalMidnight(new Date('2026-11-28T14:30:00Z'))).toBe(30 * 60 * 1000);
  });
});

describe('msUntilNextLocalHour', () => {
  it('その日の hour 時がまだならその時刻まで、過ぎていれば（ちょうども）翌日のその時刻まで', () => {
    expect(msUntilNextLocalHour(new Date(2026, 11, 5, 11, 59, 0), 12)).toBe(60_000);
    expect(msUntilNextLocalHour(new Date(2026, 11, 5, 12, 0, 0), 12)).toBe(24 * 60 * 60 * 1000);
    expect(msUntilNextLocalHour(new Date(2026, 11, 5, 13, 0, 0), 12)).toBe(23 * 60 * 60 * 1000);
  });
});

describe('msUntilNextDayBoundary（design.md 5.9）', () => {
  it('午前は12時まで、午後は0時まで', () => {
    expect(msUntilNextDayBoundary(new Date(2026, 11, 5, 9, 0, 0), 12)).toBe(3 * 60 * 60 * 1000);
    expect(msUntilNextDayBoundary(new Date(2026, 11, 5, 12, 0, 0), 12)).toBe(12 * 60 * 60 * 1000);
    expect(msUntilNextDayBoundary(new Date(2026, 11, 5, 23, 30, 0), 12)).toBe(30 * 60 * 1000);
    expect(msUntilNextDayBoundary(new Date(2026, 11, 6, 0, 0, 0), 12)).toBe(12 * 60 * 60 * 1000);
  });
});
