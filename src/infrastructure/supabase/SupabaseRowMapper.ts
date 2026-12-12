import { Checklist } from '../../domain/checklist/Checklist';
import type { Item, ItemSnapshot } from '../../domain/checklist/Item';
import { CorruptDataError } from '../serialization/errors';
import {
  isRecord,
  parseDate,
  parseDateOrNull,
  parseLocalDateOrNull,
  requireNumber,
  requireNumberArrayOrNull,
  requireString,
  requireStringOrNull,
} from '../serialization/fieldReaders';
import type { ChecklistRow, ChecklistWithItemsRow, ItemRow } from './rows';

function itemFromRow(raw: unknown, path: string): ItemSnapshot {
  if (!isRecord(raw)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return {
    id: requireString(raw, 'id', path),
    name: requireString(raw, 'name', path),
    quantity: requireNumber(raw, 'quantity', path),
    sortOrder: requireNumber(raw, 'sort_order', path),
    checkedAt: parseDateOrNull(raw, 'checked_at', path),
    checkedBy: requireStringOrNull(raw, 'checked_by', path),
    // 列が無い（マイグレーション 20261129000700 の前の行の形）なら null として読む（5.7）
    icon: 'icon' in raw ? requireStringOrNull(raw, 'icon', path) : null,
    // 列が無い（マイグレーション 20261208001500 の前の行の形）なら null（毎日）として読む（5.9）
    weekdays: 'weekdays' in raw ? requireNumberArrayOrNull(raw, 'weekdays', path) : null,
    // 列が無い（マイグレーション 20261209001600 の前の行の形）なら null（今回だけでない）として読む（5.10）
    onlyOn: 'only_on' in raw ? parseLocalDateOrNull(raw, 'only_on', path) : null,
    // 列が無い（マイグレーション 20261214002000 の前の行の形）なら null（スキップしていない）として読む（5.13）
    skippedAt: 'skipped_at' in raw ? parseDateOrNull(raw, 'skipped_at', path) : null,
    skippedBy: 'skipped_by' in raw ? requireStringOrNull(raw, 'skipped_by', path) : null,
    createdAt: parseDate(raw, 'created_at', path),
    updatedAt: parseDate(raw, 'updated_at', path),
  };
}

/** Supabase の行 ⇔ ドメインの変換（design.md 9.9） */
export const SupabaseRowMapper = {
  /** リスト1件（items を埋め込んだ行・未検証）をドメインに変換する。形式・業務ルールのどちらに違反しても CorruptDataError */
  fromRow(raw: unknown, path = 'checklist'): Checklist {
    if (!isRecord(raw)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
    const items = raw.items;
    if (!Array.isArray(items)) throw new CorruptDataError(`${path}.items が配列ではありません`);
    const snapshot = {
      id: requireString(raw, 'id', path),
      name: requireString(raw, 'name', path),
      lastResetAt: parseDateOrNull(raw, 'last_reset_at', path),
      lastResetBy: requireStringOrNull(raw, 'last_reset_by', path),
      // 列が無い（マイグレーション 20261210001700 の前の行の形）なら 0 として読む（作成日時の順に並ぶ。5.11）
      sortOrder: 'sort_order' in raw ? requireNumber(raw, 'sort_order', path) : 0,
      createdAt: parseDate(raw, 'created_at', path),
      updatedAt: parseDate(raw, 'updated_at', path),
      items: items.map((item, i) => itemFromRow(item, `${path}.items[${i}]`)),
    };
    try {
      return Checklist.restore(snapshot);
    } catch (e) {
      throw new CorruptDataError(`${path} が不正です: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
  },

  toChecklistRow(checklist: Checklist, householdId: string): ChecklistRow {
    return {
      id: checklist.id,
      household_id: householdId,
      name: checklist.name,
      last_reset_at: checklist.lastResetAt?.toISOString() ?? null,
      last_reset_by: checklist.lastResetBy,
      sort_order: checklist.sortOrder,
      created_at: checklist.createdAt.toISOString(),
      updated_at: checklist.updatedAt.toISOString(),
    };
  },

  toItemRow(item: Item, checklistId: string, householdId: string): ItemRow {
    const s = item.toSnapshot();
    return {
      id: s.id,
      household_id: householdId,
      checklist_id: checklistId,
      name: s.name,
      quantity: s.quantity,
      sort_order: s.sortOrder,
      checked_at: s.checkedAt?.toISOString() ?? null,
      checked_by: s.checkedBy,
      icon: s.icon,
      weekdays: s.weekdays === null ? null : [...s.weekdays],
      only_on: s.onlyOn?.toString() ?? null,
      skipped_at: s.skippedAt?.toISOString() ?? null,
      skipped_by: s.skippedBy,
      created_at: s.createdAt.toISOString(),
      updated_at: s.updatedAt.toISOString(),
    };
  },

  /** 全置き換え・取り込み用（リスト行に持ち物の行を埋め込む） */
  toChecklistWithItemsRow(checklist: Checklist, householdId: string): ChecklistWithItemsRow {
    return {
      ...SupabaseRowMapper.toChecklistRow(checklist, householdId),
      items: checklist.items.map((i) => SupabaseRowMapper.toItemRow(i, checklist.id, householdId)),
    };
  },
};
