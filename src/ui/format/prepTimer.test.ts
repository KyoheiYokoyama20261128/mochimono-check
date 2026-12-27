import { describe, expect, it } from 'vitest';
import { minutesText, prepTimerText } from './prepTimer';

describe('したくタイマーの文（design.md 5.19）', () => {
  it('選ぶ時間と残りの分。分の読みは数で変わる', () => {
    expect(([5, 10, 15] as const).map(minutesText)).toEqual(['5ふん', '10ぷん', '15ふん']);
    expect([2, 3, 4, 6, 7, 8, 9, 11, 12, 14].map((n) => prepTimerText('running', n, 'train'))).toEqual([
      'あと 2ふん',
      'あと 3ぷん',
      'あと 4ぷん',
      'あと 6ぷん',
      'あと 7ふん',
      'あと 8ぷん',
      'あと 9ふん',
      'あと 11ぷん',
      'あと 12ふん',
      'あと 14ぷん',
    ]);
    expect(prepTimerText('running', 1, 'train')).toBe('あと すこし');
  });

  it('着いたとき（バスはバス停）・準備OKになったとき', () => {
    expect(prepTimerText('arrived', 0, 'train')).toBe('えきに ついたよ。あと すこし がんばろう');
    expect(prepTimerText('arrived', 0, 'bus')).toBe('バスていに ついたよ。あと すこし がんばろう');
    expect(prepTimerText('inTime', 3, 'train')).toBe('まにあったね！');
    expect(prepTimerText('done', 0, 'train')).toBe('じゅんび できたね！');
  });
});
