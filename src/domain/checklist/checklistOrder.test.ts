import { describe, expect, it } from 'vitest';
import { Checklist } from './Checklist';
import { compareChecklists, moveChecklist, nextChecklistSortOrder, sortChecklists } from './checklistOrder';
import { ChecklistNotFoundError, ValidationError } from './errors';

// 一覧のリストの並び順（design.md 5.11）

/** 2026-12-06 00:00 UTC から minutes 分後 */
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 6) + minutes * 60_000);

function list(id: string, sortOrder: number, createdMinutes = 0): Checklist {
  return Checklist.create({ id, name: id, now: at(createdMinutes), sortOrder });
}

/** a, b, c, d（1000, 2000, 3000, 4000） */
function four(): Checklist[] {
  return [list('a', 1000), list('b', 2000), list('c', 3000), list('d', 4000)];
}

const order = (lists: readonly Checklist[]) => sortChecklists(lists).map((c) => c.id);

/** moveChecklist の結果（変わったリスト）を元の一覧に反映した並び */
function apply(lists: readonly Checklist[], changed: readonly Checklist[]): Checklist[] {
  const byId = new Map(changed.map((c) => [c.id, c]));
  return lists.map((c) => byId.get(c.id) ?? c);
}

describe('compareChecklists / sortChecklists', () => {
  it('sortOrder の昇順。同じなら作成日時、ID の順', () => {
    const lists = [list('z', 2000, 0), list('y', 1000, 5), list('x', 1000, 5), list('w', 1000, 1)];
    expect(order(lists)).toEqual(['w', 'x', 'y', 'z']);
    expect(compareChecklists(lists[0]!, lists[0]!)).toBe(0);
  });

  it('元の配列は変えない', () => {
    const lists = [list('b', 2000), list('a', 1000)];
    sortChecklists(lists);
    expect(lists.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('nextChecklistSortOrder', () => {
  it('リストが無ければ 1000、あれば最大 + 1000（並びや負の値に関係なく）', () => {
    expect(nextChecklistSortOrder([])).toBe(1000);
    expect(nextChecklistSortOrder([list('a', 2500), list('b', -3000)])).toBe(3500);
    expect(nextChecklistSortOrder([list('a', -3000)])).toBe(-2000);
  });
});

describe('moveChecklist', () => {
  it('上へ: 前後の中間の値を入れ、変わったリスト1件だけを返す', () => {
    const lists = four();
    const changed = moveChecklist(lists, 'c', 1, at(30));
    expect(changed.map((c) => [c.id, c.sortOrder])).toEqual([['c', 1500]]);
    expect(changed[0]!.updatedAt).toEqual(at(30));
    expect(order(apply(lists, changed))).toEqual(['a', 'c', 'b', 'd']);
  });

  it('下へ・先頭へ・末尾へ', () => {
    const lists = four();
    expect(moveChecklist(lists, 'b', 2, at(30)).map((c) => c.sortOrder)).toEqual([3500]);
    expect(moveChecklist(lists, 'c', 0, at(30)).map((c) => c.sortOrder)).toEqual([0]);
    expect(moveChecklist(lists, 'a', 3, at(30)).map((c) => c.sortOrder)).toEqual([5000]);
    expect(order(apply(lists, moveChecklist(lists, 'a', 3, at(30))))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('範囲外の位置は先頭・末尾に丸める。同じ位置・1件だけなら空。整数でなければ ValidationError', () => {
    const lists = four();
    expect(order(apply(lists, moveChecklist(lists, 'c', -5, at(30))))).toEqual(['c', 'a', 'b', 'd']);
    expect(order(apply(lists, moveChecklist(lists, 'b', 99, at(30))))).toEqual(['a', 'c', 'd', 'b']);
    expect(moveChecklist(lists, 'b', 1, at(30))).toEqual([]);
    expect(moveChecklist([list('a', 1000)], 'a', 0, at(30))).toEqual([]);
    expect(() => moveChecklist(lists, 'b', 1.5, at(30))).toThrow(ValidationError);
  });

  it('渡した配列の並びに関係なく、一覧の並びで位置を数える', () => {
    const shuffled = [list('d', 4000), list('b', 2000), list('a', 1000), list('c', 3000)];
    expect(order(apply(shuffled, moveChecklist(shuffled, 'd', 0, at(30))))).toEqual(['d', 'a', 'b', 'c']);
  });

  it('見つからない ID は ChecklistNotFoundError', () => {
    expect(() => moveChecklist(four(), 'x', 0, at(30))).toThrow(ChecklistNotFoundError);
  });

  it('前後の差が 1 未満なら全体を 1000 刻みで振り直し、値の変わったリストを全部返す', () => {
    // a と b の間に何度も入れると間隔が詰まる
    let lists = [list('a', 1000), list('b', 2000), list('c', 3000)];
    let renumbered: Checklist[] | null = null;
    for (let n = 0; n < 20 && renumbered === null; n++) {
      const mover = order(lists)[2]!;
      const changed = moveChecklist(lists, mover, 1, at(30 + n));
      if (changed.length > 1) renumbered = changed;
      lists = apply(lists, changed);
    }
    expect(renumbered).not.toBeNull();
    expect(order(lists).map((id) => lists.find((c) => c.id === id)!.sortOrder)).toEqual([1000, 2000, 3000]);
  });

  it('同じ並び順のリスト（マイグレーション前の行など）も並べ替えられる', () => {
    const lists = [list('a', 0, 0), list('b', 0, 1), list('c', 0, 2)];
    const changed = moveChecklist(lists, 'c', 1, at(30));
    expect(order(apply(lists, changed))).toEqual(['a', 'c', 'b']);
    expect(changed.map((c) => c.id).sort()).toEqual(['a', 'b', 'c']);
  });
});
