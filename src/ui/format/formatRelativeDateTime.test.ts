import { describe, expect, it } from 'vitest';
import { formatRelativeDateTime, isSameLocalDay } from './formatRelativeDateTime';

// テストは TZ=Asia/Tokyo で実行される。now は引数で注入する
const now = new Date(2026, 10, 28, 9, 0); // 2026/11/28 9:00 JST

describe('formatRelativeDateTime', () => {
  it('今日なら「今日 7:30」', () => {
    expect(formatRelativeDateTime(new Date(2026, 10, 28, 7, 30), now)).toBe('今日 7:30');
  });

  it('今日の 0:00 も今日', () => {
    expect(formatRelativeDateTime(new Date(2026, 10, 28, 0, 0), now)).toBe('今日 0:00');
  });

  it('昨日なら「昨日 21:10」', () => {
    expect(formatRelativeDateTime(new Date(2026, 10, 27, 21, 10), now)).toBe('昨日 21:10');
  });

  it('昨日の 23:59 は昨日、今日の 0:00 は今日（境界）', () => {
    const justAfterMidnight = new Date(2026, 10, 28, 0, 1);
    expect(formatRelativeDateTime(new Date(2026, 10, 27, 23, 59), justAfterMidnight)).toBe('昨日 23:59');
    expect(formatRelativeDateTime(new Date(2026, 10, 28, 0, 0), justAfterMidnight)).toBe('今日 0:00');
  });

  it('それ以前は「11/25 8:00」', () => {
    expect(formatRelativeDateTime(new Date(2026, 10, 25, 8, 0), now)).toBe('11/25 8:00');
  });

  it('月をまたいだ昨日も昨日', () => {
    expect(formatRelativeDateTime(new Date(2026, 10, 30, 20, 5), new Date(2026, 11, 1, 7, 0))).toBe('昨日 20:05');
  });

  it('年が違えば「2025/11/25 8:00」', () => {
    expect(formatRelativeDateTime(new Date(2025, 10, 25, 8, 0), now)).toBe('2025/11/25 8:00');
  });

  it('年をまたいだ昨日（12/31 → 1/1）は昨日', () => {
    expect(formatRelativeDateTime(new Date(2025, 11, 31, 22, 0), new Date(2026, 0, 1, 7, 0))).toBe('昨日 22:00');
  });

  it('端末ローカルの日付で判定する（UTC では前日でも JST で今日なら今日）', () => {
    // 2026-11-27T22:30Z = JST 11/28 7:30
    expect(formatRelativeDateTime(new Date('2026-11-27T22:30:00Z'), now)).toBe('今日 7:30');
  });
});

describe('isSameLocalDay', () => {
  it('同じ日なら true、前日なら false', () => {
    expect(isSameLocalDay(new Date(2026, 10, 28, 0, 0), now)).toBe(true);
    expect(isSameLocalDay(new Date(2026, 10, 27, 23, 59), now)).toBe(false);
  });
});
