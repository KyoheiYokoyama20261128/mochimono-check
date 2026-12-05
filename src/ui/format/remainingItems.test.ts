import { describe, expect, it } from 'vitest';
import { formatRemainingItems } from './remainingItems';

describe('formatRemainingItems（design.md 4.1 S1）', () => {
  it('残りが1〜3個なら名前を並び順どおりに「、」でつなぐ', () => {
    expect(formatRemainingItems(['帽子'], 5)).toBe('あと：帽子');
    expect(formatRemainingItems(['帽子', '水筒'], 4)).toBe('あと：帽子、水筒');
    expect(formatRemainingItems(['着替え', '帽子', '水筒'], 1)).toBe('あと：着替え、帽子、水筒');
  });

  it('残りが4個以上なら出さない', () => {
    expect(formatRemainingItems(['a', 'b', 'c', 'd'], 2)).toBeNull();
  });

  it('1つもチェックしていなければ出さない（まだ始めていない）', () => {
    expect(formatRemainingItems(['帽子', '水筒'], 0)).toBeNull();
  });

  it('残りが無ければ（準備OK・持ち物なし）出さない', () => {
    expect(formatRemainingItems([], 6)).toBeNull();
    expect(formatRemainingItems([], 0)).toBeNull();
  });
});
