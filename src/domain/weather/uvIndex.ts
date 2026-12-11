/** UV 指数の強さ（WHO の区分。design-advice.md Q-A45） */
export type UvIndexLevel = 'low' | 'moderate' | 'high' | 'veryHigh' | 'extreme';

/** UV 指数（小数）→ 強さ。区分は整数に丸めた値で決める（0〜2 弱い、3〜5 中程度、6〜7 強い、8〜10 非常に強い、11以上 極端に強い） */
export function uvIndexLevel(uvIndex: number): UvIndexLevel {
  const n = Math.round(uvIndex);
  if (n <= 2) return 'low';
  if (n <= 5) return 'moderate';
  if (n <= 7) return 'high';
  if (n <= 10) return 'veryHigh';
  return 'extreme';
}

const LABELS: Record<UvIndexLevel, string> = {
  low: '弱い',
  moderate: '中程度',
  high: '強い',
  veryHigh: '非常に強い',
  extreme: '極端に強い',
};

/** 強さの日本語（「弱い」） */
export function uvIndexLevelLabel(level: UvIndexLevel): string {
  return LABELS[level];
}
