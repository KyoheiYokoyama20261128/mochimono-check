import { normalizeForMatching } from '../shared/normalizeForMatching';
import { NAME_MAX_LENGTH, QUANTITY_MAX, QUANTITY_MIN } from './validation';

/** 候補の最大件数（design.md 5.10「AI の候補から追加」） */
export const ITEM_SUGGESTIONS_MAX = 10;

/** 情報から足す持ち物の候補（名前・数量）。AI の答えを normalizeItemSuggestions でそろえたもの */
export interface ItemSuggestion {
  readonly name: string;
  readonly quantity: number;
}

/**
 * AI の答えを持ち物の候補にそろえる（design.md 5.10「AI の候補から追加」、design-advice.md Q-A43）。
 * - 名前は前後の空白を除き、改行・続く空白は1つの空白にまとめる。空・30文字を超えるものは捨てる
 *   （文になっているものを切って使わない）
 * - 数量は 1〜99 の整数でなければ 1
 * - 表記ゆれ（normalizeForMatching）で同じ名前は最初の1つだけ
 * - 最大 ITEM_SUGGESTIONS_MAX 件。並びは答えの順
 */
export function normalizeItemSuggestions(raw: readonly { name: unknown; quantity: unknown }[]): ItemSuggestion[] {
  const result: ItemSuggestion[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (result.length >= ITEM_SUGGESTIONS_MAX) break;
    if (typeof r.name !== 'string') continue;
    const name = r.name.replace(/\s+/gu, ' ').trim();
    if (name.length === 0 || [...name].length > NAME_MAX_LENGTH) continue;
    const key = normalizeForMatching(name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    const q = r.quantity;
    const quantity = typeof q === 'number' && Number.isInteger(q) && q >= QUANTITY_MIN && q <= QUANTITY_MAX ? q : QUANTITY_MIN;
    result.push({ name, quantity });
  }
  return result;
}
