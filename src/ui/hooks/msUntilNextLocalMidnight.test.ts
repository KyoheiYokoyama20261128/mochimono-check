import { describe, expect, it } from 'vitest';
import { msUntilNextLocalMidnight } from './msUntilNextLocalMidnight';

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
