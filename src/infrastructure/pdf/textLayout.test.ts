import { describe, expect, it } from 'vitest';
import { layoutRows, type PositionedText } from './textLayout';

const t = (str: string, x: number, y: number, width = str.length * 10, height = 10): PositionedText => ({ str, x, y, width, height });

describe('layoutRows', () => {
  it('上の行から、行の中は左から並べる', () => {
    expect(layoutRows([t('下', 0, 100), t('上', 0, 200), t('右', 10, 200)])).toBe('上右\n下');
  });

  it('少しずれた y は同じ行。離れた文字はタブ、少しの隙間は空白', () => {
    const rows = [t('2日', 0, 500), t('(水)', 20, 501), t('ごはん', 100, 498), t('牛乳', 200, 500), t('A', 300, 500), t('B', 313, 500)];
    expect(layoutRows(rows)).toBe('2日(水)\tごはん\t牛乳\tA B');
  });

  it('空白だけの断片・おかしな位置は捨てる', () => {
    expect(layoutRows([t('  ', 0, 0), t('a', Number.NaN, 0), t('b', 0, 0)])).toBe('b');
    expect(layoutRows([])).toBe('');
  });

  it('文字の高さの 0.6 倍の隙間からタブ', () => {
    expect(layoutRows([t('a', 0, 0, 10), t('b', 15, 0, 10)])).toBe('a b');
    expect(layoutRows([t('a', 0, 0, 10), t('b', 16, 0, 10)])).toBe('a\tb');
  });

  it('高さ 0 の断片も扱える', () => {
    expect(layoutRows([t('a', 0, 100, 5, 0), t('b', 5, 101, 5, 0)])).toBe('ab');
  });
});
