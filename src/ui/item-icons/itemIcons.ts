import type { ItemIconId } from '../../domain/checklist/Item';
import { normalizeForMatching } from '../../domain/shared/normalizeForMatching';
import catalog from './catalog.json';

/**
 * 持ち物アイコンの一覧と、ID → 画像 URL・名前からの候補（design.md 5.7）。
 * 画像は public/item-icons/ に置き、一覧（catalog.json）はここから import する。
 * 表示用のデータなので UI 層に置く（ドメインは ID の形式だけを検証する）。
 */

export interface ItemIcon {
  id: ItemIconId;
  /** 日本語の表示名（「Tシャツ」） */
  label: string;
  /** 画像の URL（base を含む） */
  url: string;
}

interface CatalogEntry {
  id: string;
  label: string;
  /** 名前からの候補に使う別名・読みがな（「くつした」「ソックス」） */
  aliases: string[];
  file: string;
}

function iconUrl(file: string): string {
  return `${import.meta.env.BASE_URL}item-icons/${file}`;
}

/** 表示順のアイコン一覧 */
export const ITEM_ICONS: readonly ItemIcon[] = Object.freeze(
  (catalog as readonly CatalogEntry[]).map((e) => Object.freeze({ id: e.id, label: e.label, url: iconUrl(e.file) })),
);

const BY_ID = new Map(ITEM_ICONS.map((icon) => [icon.id, icon]));

/** アイコンの ID から表示用の情報。null・一覧に無い ID（新しい版のアイコンなど）は null（何も表示しない） */
export function itemIconOf(id: ItemIconId | null): ItemIcon | null {
  return id === null ? null : (BY_ID.get(id) ?? null);
}

/** 候補に使う語（ラベル＋別名）を表記ゆれを吸収した形にしたもの */
const MATCH_TERMS: readonly { id: ItemIconId; term: string }[] = (catalog as readonly CatalogEntry[]).flatMap((e) =>
  [e.label, ...e.aliases].map((word) => ({ id: e.id, term: normalizeForMatching(word) })),
);

/**
 * 持ち物の名前がアイコンのラベルか別名を含めば（部分一致）、そのアイコンの ID（design.md 5.7）。
 * 比較は表記ゆれを吸収する（ひらがな・カタカナ、全角・半角、空白、英字の大小）。
 * 複数の語を含むときは長い語を優先する（「半ズボン」は「ズボン」ではなく「半ズボン」）。
 * 同じ長さなら名前の後ろにある方（日本語の複合語は最後の語が中心。「パンツタイプおむつ」→ おむつ）、
 * それも同じなら一覧の順。
 */
export function suggestItemIcon(name: string): ItemIconId | null {
  const target = normalizeForMatching(name);
  if (target === '') return null;
  let best: { id: ItemIconId; length: number; index: number } | null = null;
  for (const { id, term } of MATCH_TERMS) {
    const index = target.lastIndexOf(term);
    if (index < 0) continue;
    const length = term.length;
    if (best === null || length > best.length || (length === best.length && index > best.index)) {
      best = { id, length, index };
    }
  }
  return best?.id ?? null;
}
