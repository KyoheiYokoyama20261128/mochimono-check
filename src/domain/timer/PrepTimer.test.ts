import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { PrepTimer } from './PrepTimer';

const START = new Date('2026-12-10T22:30:00Z');
const after = (minutes: number, seconds = 0) => new Date(START.getTime() + (minutes * 60 + seconds) * 1000);

describe('PrepTimer（したくタイマー。design.md 5.19・Q36）', () => {
  const timer = PrepTimer.start('list-1', 10, START);

  it('選べるのは 5・10・15分だけ', () => {
    expect([5, 10, 15].map((m) => PrepTimer.start('a', m as 5, START).endsAt)).toEqual([after(5), after(10), after(15)]);
    expect(() => PrepTimer.start('a', 7 as 5, START)).toThrow(ValidationError);
    expect(() => PrepTimer.start('', 5, START)).toThrow(ValidationError);
    expect(() => PrepTimer.start('a', 5, new Date('x'))).toThrow(ValidationError);
  });

  it('進み具合は始めた時刻からの割合で、0〜1 に収まる', () => {
    expect([after(0), after(2, 30), after(5), after(10), after(30)].map((t) => timer.progress(t))).toEqual([0, 0.25, 0.5, 1, 1]);
    expect(timer.progress(after(-1))).toBe(0);
  });

  it('残りの分は切り上げ。着いたら 0', () => {
    expect([after(0), after(0, 1), after(1), after(9), after(9, 59), after(10), after(20)].map((t) => timer.remainingMinutes(t))).toEqual([
      10, 10, 9, 1, 1, 0, 0,
    ]);
  });

  it('状態: 走っている → 着いた。準備OKになった時刻が着く前（ちょうども）なら間に合った、後なら終わった', () => {
    expect(timer.state(after(9, 59), null)).toBe('running');
    expect(timer.state(after(10), null)).toBe('arrived');
    expect(timer.state(after(3), after(3))).toBe('inTime');
    expect(timer.state(after(40), after(10))).toBe('inTime'); // あとで開き直しても結果は変わらない
    expect(timer.state(after(12), after(10, 1))).toBe('done');
  });

  it('着いて1時間たったもの・時計が始めた時刻より前に戻ったものは出さない', () => {
    expect(timer.isExpired(after(0))).toBe(false);
    expect(timer.isExpired(after(69, 59))).toBe(false);
    expect(timer.isExpired(after(70))).toBe(true);
    expect(timer.isExpired(after(0, -1))).toBe(true);
  });
});
