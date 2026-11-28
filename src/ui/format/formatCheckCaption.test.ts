import { describe, expect, it } from 'vitest';
import { formatCheckCaption, memberNameOf } from './formatCheckCaption';

// テストは TZ=Asia/Tokyo で実行される。now は引数で注入する
const now = new Date(2026, 10, 28, 9, 0); // 2026/11/28 9:00 JST

describe('formatCheckCaption', () => {
  it('今日なら時刻と名前だけ「7:30 パパ」', () => {
    expect(formatCheckCaption(new Date(2026, 10, 28, 7, 30), now, 'パパ')).toBe('7:30 パパ');
  });

  it('昨日は「昨日 21:10 ママ」', () => {
    expect(formatCheckCaption(new Date(2026, 10, 27, 21, 10), now, 'ママ')).toBe('昨日 21:10 ママ');
  });

  it('それ以前は「11/25 8:00 ママ」、年が違えば年も', () => {
    expect(formatCheckCaption(new Date(2026, 10, 25, 8, 0), now, 'ママ')).toBe('11/25 8:00 ママ');
    expect(formatCheckCaption(new Date(2025, 10, 25, 8, 0), now, 'ママ')).toBe('2025/11/25 8:00 ママ');
  });

  it('名前がなければ日時だけ', () => {
    expect(formatCheckCaption(new Date(2026, 10, 28, 7, 30), now, null)).toBe('7:30');
    expect(formatCheckCaption(new Date(2026, 10, 27, 21, 10), now, null)).toBe('昨日 21:10');
  });

  it('端末ローカルの日付で今日を判定する（UTC では前日でも JST で今日なら時刻だけ）', () => {
    expect(formatCheckCaption(new Date('2026-11-27T22:30:00Z'), now, 'パパ')).toBe('7:30 パパ');
  });
});

describe('memberNameOf', () => {
  const names = new Map([['m1', 'パパ']]);

  it('ID から表示名を引く', () => {
    expect(memberNameOf(names, 'm1')).toBe('パパ');
  });

  it('記録なし・引けない ID・ローカルモード（names が null）は null', () => {
    expect(memberNameOf(names, null)).toBeNull();
    expect(memberNameOf(names, 'gone')).toBeNull();
    expect(memberNameOf(null, 'm1')).toBeNull();
  });
});
