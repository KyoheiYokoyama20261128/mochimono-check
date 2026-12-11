import { describe, expect, it } from 'vitest';
import { uvIndexLevel, uvIndexLevelLabel } from './uvIndex';

describe('uvIndexLevel（WHO の区分。Q-A45）', () => {
  it.each([
    [0, 'low'],
    [2.4, 'low'],
    [2.5, 'moderate'],
    [5, 'moderate'],
    [6, 'high'],
    [7.4, 'high'],
    [8, 'veryHigh'],
    [10, 'veryHigh'],
    [10.5, 'extreme'],
    [14, 'extreme'],
  ] as const)('%s → %s', (uv, level) => {
    expect(uvIndexLevel(uv)).toBe(level);
  });

  it('日本語の呼び方', () => {
    expect(['low', 'moderate', 'high', 'veryHigh', 'extreme'].map((l) => uvIndexLevelLabel(l as never))).toEqual([
      '弱い',
      '中程度',
      '強い',
      '非常に強い',
      '極端に強い',
    ]);
  });
});
