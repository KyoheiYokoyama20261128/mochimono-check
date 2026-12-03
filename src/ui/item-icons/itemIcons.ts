import type { ItemIconId } from '../../domain/checklist/Item';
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

/**
 * 持ち物の名前が一覧のラベルを含めば（部分一致）、そのアイコンの ID（design.md 5.7）。
 * 複数のラベルを含むときは長いラベルを優先する（「半ズボン」は「ズボン」ではなく「半ズボン」）。
 * 同じ長さなら名前の中で先に出てくる方、それも同じなら一覧の順。
 */
export function suggestItemIcon(name: string): ItemIconId | null {
  const target = name.trim();
  if (target === '') return null;
  let best: { id: ItemIconId; length: number; index: number } | null = null;
  for (const icon of ITEM_ICONS) {
    const index = target.indexOf(icon.label);
    if (index < 0) continue;
    const length = icon.label.length;
    if (best === null || length > best.length || (length === best.length && index < best.index)) {
      best = { id: icon.id, length, index };
    }
  }
  return best?.id ?? null;
}
