import type { Checklist } from '../../domain/checklist/Checklist';
import type { ChecklistRow, ItemRow } from './rows';
import { SupabaseRowMapper } from './SupabaseRowMapper';

/** RPC save_checklist の引数（design.md 9.4） */
export interface SaveChecklistPayload {
  /** 'upsert': 新しいリスト（再送されても重複しない）／'update': リスト行も変わった／'items_only': 持ち物だけ */
  mode: 'upsert' | 'update' | 'items_only';
  checklist: ChecklistRow;
  upsertItems: ItemRow[];
  deleteItemIds: string[];
}

function sameChecklistRow(a: ChecklistRow, b: ChecklistRow): boolean {
  return (
    a.name === b.name &&
    a.last_reset_at === b.last_reset_at &&
    a.last_reset_by === b.last_reset_by &&
    a.sort_order === b.sort_order &&
    a.updated_at === b.updated_at
  );
}

function sameNumbers(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sameItemRow(a: ItemRow, b: ItemRow): boolean {
  return (
    a.name === b.name &&
    a.quantity === b.quantity &&
    a.sort_order === b.sort_order &&
    a.checked_at === b.checked_at &&
    a.checked_by === b.checked_by &&
    a.icon === b.icon &&
    sameNumbers(a.weekdays, b.weekdays) &&
    a.only_on === b.only_on &&
    a.skipped_at === b.skipped_at &&
    a.skipped_by === b.skipped_by &&
    a.created_at === b.created_at &&
    a.updated_at === b.updated_at
  );
}

/**
 * base（前回読んだ・書いた内容）と next の差分（design.md 9.9）。
 * base が null なら新規（upsert・全持ち物）。変更がなければ null。
 * 変わった行だけを送るので、相手が同時に触った別の持ち物を古い値で上書きしない。
 */
export function diffChecklist(
  base: Checklist | null,
  next: Checklist,
  householdId: string,
): SaveChecklistPayload | null {
  const checklist = SupabaseRowMapper.toChecklistRow(next, householdId);
  const nextItems = next.items.map((i) => SupabaseRowMapper.toItemRow(i, next.id, householdId));
  if (base === null) return { mode: 'upsert', checklist, upsertItems: nextItems, deleteItemIds: [] };

  const baseItems = new Map(base.items.map((i) => [i.id, SupabaseRowMapper.toItemRow(i, base.id, householdId)]));
  const upsertItems = nextItems.filter((row) => {
    const before = baseItems.get(row.id);
    return before === undefined || !sameItemRow(before, row);
  });
  const nextIds = new Set(nextItems.map((row) => row.id));
  const deleteItemIds = [...baseItems.keys()].filter((id) => !nextIds.has(id));
  const listChanged = !sameChecklistRow(SupabaseRowMapper.toChecklistRow(base, householdId), checklist);

  if (!listChanged && upsertItems.length === 0 && deleteItemIds.length === 0) return null;
  return { mode: listChanged ? 'update' : 'items_only', checklist, upsertItems, deleteItemIds };
}
