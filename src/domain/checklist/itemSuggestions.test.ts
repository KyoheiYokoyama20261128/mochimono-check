import { describe, expect, it } from 'vitest';
import { ITEM_SUGGESTIONS_MAX, normalizeItemSuggestions } from './itemSuggestions';

describe('normalizeItemSuggestions（design.md 5.10「AI の候補から追加」）', () => {
  it('答えの順に、名前と数量をそのまま候補にする', () => {
    expect(
      normalizeItemSuggestions([
        { name: 'お弁当', quantity: 1 },
        { name: '着替え', quantity: 2 },
      ]),
    ).toEqual([
      { name: 'お弁当', quantity: 1 },
      { name: '着替え', quantity: 2 },
    ]);
  });

  it('名前の前後の空白を除き、改行・続く空白は1つの空白にまとめる', () => {
    expect(normalizeItemSuggestions([{ name: '  レジャー\n　シート ', quantity: 1 }])).toEqual([{ name: 'レジャー シート', quantity: 1 }]);
  });

  it('空・30文字を超える名前・名前が文字列でないものは捨てる（切って使わない）', () => {
    expect(
      normalizeItemSuggestions([
        { name: ' ', quantity: 1 },
        { name: 'あ'.repeat(31), quantity: 1 },
        { name: null, quantity: 1 },
        { name: 'あ'.repeat(30), quantity: 1 },
      ]),
    ).toEqual([{ name: 'あ'.repeat(30), quantity: 1 }]);
  });

  it('数量は 1〜99 の整数でなければ 1', () => {
    const quantities = normalizeItemSuggestions(
      [0, 1, 99, 100, 2.5, -1, '2', null].map((quantity, i) => ({ name: `持ち物${i}`, quantity })),
    ).map((s) => s.quantity);
    expect(quantities).toEqual([1, 1, 99, 1, 1, 1, 1, 1]);
  });

  it('表記ゆれ（全角・半角、カタカナ・ひらがな、空白、英字の大小）で同じ名前は最初の1つだけ', () => {
    expect(
      normalizeItemSuggestions([
        { name: 'タオル', quantity: 2 },
        { name: 'ﾀｵﾙ', quantity: 1 },
        { name: 'たおる', quantity: 1 },
        { name: 'Tシャツ', quantity: 1 },
        { name: 'ｔ シャツ', quantity: 1 },
      ]),
    ).toEqual([
      { name: 'タオル', quantity: 2 },
      { name: 'Tシャツ', quantity: 1 },
    ]);
  });

  it(`最大 ${ITEM_SUGGESTIONS_MAX} 件`, () => {
    const raw = Array.from({ length: 12 }, (_, i) => ({ name: `持ち物${i}`, quantity: 1 }));
    expect(normalizeItemSuggestions(raw)).toHaveLength(ITEM_SUGGESTIONS_MAX);
    expect(normalizeItemSuggestions([])).toEqual([]);
  });
});
