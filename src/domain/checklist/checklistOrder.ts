import { SORT_ORDER_STEP, type Checklist, type ChecklistId } from './Checklist';
import { ChecklistNotFoundError, ValidationError } from './errors';

// 一覧（S1）のリストの並び順（design.md 5.11）。並び順は Checklist.sortOrder で、夫婦で共有する

/** 一覧の並び: sortOrder の昇順、同じなら作成日時、ID の昇順（リポジトリの findAll もこの順で返す） */
export function compareChecklists(a: Checklist, b: Checklist): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  const created = a.createdAt.getTime() - b.createdAt.getTime();
  if (created !== 0) return created;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 一覧の並びに並べ直したコピー */
export function sortChecklists(lists: readonly Checklist[]): Checklist[] {
  return [...lists].sort(compareChecklists);
}

/** 末尾に足すときの並び順（最大 + 1000。リストが無ければ 1000）。新しいリスト・複製に使う */
export function nextChecklistSortOrder(lists: readonly Checklist[]): number {
  if (lists.length === 0) return SORT_ORDER_STEP;
  return Math.max(...lists.map((c) => c.sortOrder)) + SORT_ORDER_STEP;
}

/**
 * リストの並べ替え（指定位置へ移動。持ち物の moveItem と同じ考え方）。保存が要る（並び順の変わった）リストだけを返す。
 * 移したリストに前後の中間の値（先頭なら次 − 1000、末尾なら前 + 1000）を入れる（ふつうは1件）。
 * 前後の差が 1 未満なら全体を 1000 刻みで振り直し、値の変わったリストを全部返す。
 * toIndex は範囲外なら先頭・末尾に丸める。同じ位置なら空の配列。見つからない ID は ChecklistNotFoundError
 * @param lists 今の全リスト（並びは問わない。中で一覧の並びに並べ直す）
 */
export function moveChecklist(lists: readonly Checklist[], id: ChecklistId, toIndex: number, now: Date): Checklist[] {
  if (!Number.isInteger(toIndex)) throw new ValidationError('移動先の位置が不正です', 'toIndex');
  const ordered = sortChecklists(lists);
  const fromIndex = ordered.findIndex((c) => c.id === id);
  if (fromIndex < 0) throw new ChecklistNotFoundError(id);
  const target = Math.min(Math.max(toIndex, 0), ordered.length - 1);
  if (target === fromIndex) return [];

  const moving = ordered[fromIndex] as Checklist;
  const rest = ordered.filter((c) => c.id !== id);
  const prev = rest[target - 1];
  const next = rest[target];

  if (prev !== undefined && next !== undefined && next.sortOrder - prev.sortOrder < 1) {
    const reordered = [...rest.slice(0, target), moving, ...rest.slice(target)];
    return reordered
      .map((c, i) => c.withSortOrder((i + 1) * SORT_ORDER_STEP, now))
      .filter((c, i) => c !== reordered[i]);
  }
  let sortOrder: number;
  if (prev !== undefined && next !== undefined) sortOrder = (prev.sortOrder + next.sortOrder) / 2;
  else if (prev !== undefined) sortOrder = prev.sortOrder + SORT_ORDER_STEP;
  else if (next !== undefined) sortOrder = next.sortOrder - SORT_ORDER_STEP;
  else sortOrder = SORT_ORDER_STEP;
  const moved = moving.withSortOrder(sortOrder, now);
  return moved === moving ? [] : [moved];
}
