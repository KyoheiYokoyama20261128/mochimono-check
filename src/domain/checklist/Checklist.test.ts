import { describe, expect, it } from 'vitest';
import { Checklist, defaultDuplicateName, resetUndoOf, type ChecklistSnapshot } from './Checklist';
import { DomainError, ItemNotFoundError, ResetUndoUnavailableError, ValidationError } from './errors';
import { LocalDate } from '../shared/LocalDate';

/** 数える日（曜日付きの持ち物が無いリストでは、どの日でも結果は同じ。design.md 5.9） */
const DAY = LocalDate.of(2026, 11, 28);

/** 2026-11-28 07:00 UTC から minutes 分後 */
function at(minutes: number): Date {
  return new Date(Date.UTC(2026, 10, 28, 7, 0) + minutes * 60_000);
}

function empty(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: at(0) });
}

/** 持ち物 a, b, c（sortOrder 1000, 2000, 3000） */
function withItems(): Checklist {
  return empty()
    .addItem({ id: 'a', name: '着替え', quantity: 3 }, at(1))
    .addItem({ id: 'b', name: '連絡帳', quantity: 1 }, at(2))
    .addItem({ id: 'c', name: 'タオル', quantity: 2 }, at(3));
}

const ids = (c: Checklist) => c.items.map((i) => i.id);
const orders = (c: Checklist) => c.items.map((i) => i.sortOrder);

describe('Checklist.create', () => {
  it('空のリストを作る', () => {
    const c = empty();
    expect(c.id).toBe('c1');
    expect(c.name).toBe('保育園');
    expect(c.items).toEqual([]);
    expect(c.lastResetAt).toBeNull();
    expect(c.createdAt).toEqual(at(0));
    expect(c.updatedAt).toEqual(at(0));
  });

  it('名前の前後の空白を除去し、1〜30文字を検証する', () => {
    expect(Checklist.create({ id: 'c1', name: '  旅行 ', now: at(0) }).name).toBe('旅行');
    expect(() => Checklist.create({ id: 'c1', name: ' ', now: at(0) })).toThrow(ValidationError);
    expect(() => Checklist.create({ id: 'c1', name: 'a'.repeat(31), now: at(0) })).toThrow(ValidationError);
    expect(Checklist.create({ id: 'c1', name: 'a'.repeat(30), now: at(0) }).name).toHaveLength(30);
  });

  it('空の ID は拒否する', () => {
    expect(() => Checklist.create({ id: '', name: '保育園', now: at(0) })).toThrow(ValidationError);
  });

  it('インスタンスと items は凍結されている', () => {
    const c = withItems();
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.items)).toBe(true);
  });
});

describe('rename', () => {
  it('新しいインスタンスを返し updatedAt を更新する', () => {
    const c = empty();
    const renamed = c.rename(' 公園 ', at(5));
    expect(renamed.name).toBe('公園');
    expect(renamed.updatedAt).toEqual(at(5));
    expect(renamed.createdAt).toEqual(at(0));
    expect(c.name).toBe('保育園');
  });

  it('同じ名前なら自身を返す', () => {
    const c = empty();
    expect(c.rename('保育園', at(5))).toBe(c);
  });

  it('不正な名前は拒否する', () => {
    expect(() => empty().rename('', at(5))).toThrow(ValidationError);
  });
});

describe('addItem', () => {
  it('末尾に 1000 刻みの sortOrder で追加する', () => {
    const c = withItems();
    expect(ids(c)).toEqual(['a', 'b', 'c']);
    expect(orders(c)).toEqual([1000, 2000, 3000]);
    expect(c.items[0]?.createdAt).toEqual(at(1));
    expect(c.updatedAt).toEqual(at(3));
  });

  it('数量を省略すると 1', () => {
    expect(empty().addItem({ id: 'a', name: '帽子' }, at(1)).getItem('a').quantity).toBe(1);
  });

  it('元のリストは変わらない', () => {
    const c = empty();
    c.addItem({ id: 'a', name: '帽子', quantity: 1 }, at(1));
    expect(c.items).toHaveLength(0);
  });

  it('不正な名前・数量は拒否する', () => {
    expect(() => empty().addItem({ id: 'a', name: '', quantity: 1 }, at(1))).toThrow(ValidationError);
    expect(() => empty().addItem({ id: 'a', name: '帽子', quantity: 100 }, at(1))).toThrow(ValidationError);
  });

  it('ID の重複は拒否する', () => {
    expect(() => withItems().addItem({ id: 'a', name: '帽子', quantity: 1 }, at(9))).toThrow(DomainError);
  });

  it('末尾の sortOrder の次になる（移動後でも）', () => {
    const c = withItems().moveItem('c', 0, at(4)).addItem({ id: 'd', name: '帽子' }, at(5));
    expect(ids(c)).toEqual(['c', 'a', 'b', 'd']);
    expect(c.getItem('d').sortOrder).toBe(3000);
  });
});

describe('updateItem', () => {
  it('名前と数量を変更し、持ち物の updatedAt だけ更新する', () => {
    const c = withItems();
    const updated = c.updateItem('a', { name: 'パジャマ', quantity: 2 }, at(10));
    const item = updated.getItem('a');
    expect(item.name).toBe('パジャマ');
    expect(item.quantity).toBe(2);
    expect(item.updatedAt).toEqual(at(10));
    expect(updated.updatedAt).toEqual(c.updatedAt);
    expect(c.getItem('a').name).toBe('着替え');
  });

  it('片方だけの変更もできる', () => {
    const updated = withItems().updateItem('a', { quantity: 5 }, at(10));
    expect(updated.getItem('a').name).toBe('着替え');
    expect(updated.getItem('a').quantity).toBe(5);
  });

  it('変更がなければ自身を返す', () => {
    const c = withItems();
    expect(c.updateItem('a', {}, at(10))).toBe(c);
    expect(c.updateItem('a', { name: '着替え', quantity: 3 }, at(10))).toBe(c);
  });

  it('チェック状態は保たれる', () => {
    const c = withItems().toggleItem('a', at(5)).updateItem('a', { name: 'パジャマ' }, at(10));
    expect(c.isItemChecked('a')).toBe(true);
  });

  it('不正な値・存在しない ID は拒否する', () => {
    expect(() => withItems().updateItem('a', { quantity: 0 }, at(10))).toThrow(ValidationError);
    expect(() => withItems().updateItem('a', { name: '  ' }, at(10))).toThrow(ValidationError);
    expect(() => withItems().updateItem('zzz', { name: 'x' }, at(10))).toThrow(ItemNotFoundError);
  });
});

describe('removeItem', () => {
  it('削除し updatedAt を更新する', () => {
    const c = withItems().removeItem('b', at(10));
    expect(ids(c)).toEqual(['a', 'c']);
    expect(c.updatedAt).toEqual(at(10));
  });

  it('存在しない ID は ItemNotFoundError', () => {
    try {
      withItems().removeItem('zzz', at(10));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ItemNotFoundError);
      expect(e).toBeInstanceOf(DomainError);
      expect((e as ItemNotFoundError).itemId).toBe('zzz');
    }
  });

  it('チェック済みを消すと isReady が変わりうる', () => {
    const c = withItems().toggleItem('a', at(5)).toggleItem('b', at(6));
    expect(c.isReady(DAY)).toBe(false);
    expect(c.removeItem('c', at(7)).isReady(DAY)).toBe(true);
  });
});

describe('moveItem', () => {
  it('上へ移動すると前後の中間値が入る', () => {
    const c = withItems().moveItem('c', 1, at(10));
    expect(ids(c)).toEqual(['a', 'c', 'b']);
    expect(orders(c)).toEqual([1000, 1500, 2000]);
    expect(c.getItem('c').updatedAt).toEqual(at(10));
    expect(c.getItem('a').updatedAt).toEqual(at(1));
    expect(c.updatedAt).toEqual(at(10));
  });

  it('下へ移動', () => {
    const c = withItems().moveItem('a', 1, at(10));
    expect(ids(c)).toEqual(['b', 'a', 'c']);
    expect(orders(c)).toEqual([2000, 2500, 3000]);
  });

  it('先頭へ移動すると先頭 - 1000', () => {
    const c = withItems().moveItem('c', 0, at(10));
    expect(ids(c)).toEqual(['c', 'a', 'b']);
    expect(orders(c)).toEqual([0, 1000, 2000]);
  });

  it('末尾へ移動すると末尾 + 1000', () => {
    const c = withItems().moveItem('a', 2, at(10));
    expect(ids(c)).toEqual(['b', 'c', 'a']);
    expect(orders(c)).toEqual([2000, 3000, 4000]);
  });

  it('範囲外の toIndex は先頭／末尾に丸める', () => {
    expect(ids(withItems().moveItem('a', 99, at(10)))).toEqual(['b', 'c', 'a']);
    expect(ids(withItems().moveItem('c', -5, at(10)))).toEqual(['c', 'a', 'b']);
  });

  it('同じ位置なら自身を返す', () => {
    const c = withItems();
    expect(c.moveItem('b', 1, at(10))).toBe(c);
    const single = empty().addItem({ id: 'a', name: '帽子' }, at(1));
    expect(single.moveItem('a', 3, at(10))).toBe(single);
  });

  it('整数でない toIndex・存在しない ID は拒否する', () => {
    expect(() => withItems().moveItem('a', 1.5, at(10))).toThrow(ValidationError);
    expect(() => withItems().moveItem('zzz', 0, at(10))).toThrow(ItemNotFoundError);
  });

  it('前後の差が 1 未満になったら 1000 刻みで振り直す', () => {
    // a と b の間に c, b を交互に入れ続けると間隔が半分ずつ詰まる
    let c = withItems();
    let renumberedAt = -1;
    for (let n = 0; n < 20 && renumberedAt < 0; n++) {
      c = c.moveItem(n % 2 === 0 ? 'c' : 'b', 1, at(10 + n));
      const o = orders(c);
      // 並び順は常に狭義単調増加
      for (let i = 1; i < o.length; i++) expect(o[i]).toBeGreaterThan(o[i - 1] as number);
      if (o.join() === '1000,2000,3000') renumberedAt = n;
    }
    // 差 1000 が半分ずつになり、1 未満になった次の移動で振り直される（10回の中間値挿入の後）
    expect(renumberedAt).toBe(10);
  });

  it('振り直しでは順序が正しく、並び順が変わった持ち物の updatedAt が更新される', () => {
    const snapshot: ChecklistSnapshot = {
      ...withItems().toSnapshot(),
      items: withItems()
        .toSnapshot()
        .items.map((s, i) => ({ ...s, sortOrder: [1, 1.5, 2][i] as number })),
    };
    const c = Checklist.restore(snapshot).moveItem('c', 1, at(20));
    expect(ids(c)).toEqual(['a', 'c', 'b']);
    expect(orders(c)).toEqual([1000, 2000, 3000]);
    expect(c.items.every((i) => i.updatedAt.getTime() === at(20).getTime())).toBe(true);
  });

  it('チェック状態は保たれる', () => {
    const c = withItems().toggleItem('c', at(5)).moveItem('c', 0, at(6));
    expect(c.isItemChecked('c')).toBe(true);
  });
});

describe('toggleItem / isItemChecked', () => {
  it('未チェック → toggle でチェック済み、もう一度 toggle で未チェック', () => {
    const c0 = withItems();
    expect(c0.isItemChecked('a')).toBe(false);
    const c1 = c0.toggleItem('a', at(10));
    expect(c1.isItemChecked('a')).toBe(true);
    expect(c1.getItem('a').checkedAt).toEqual(at(10));
    const c2 = c1.toggleItem('a', at(11));
    expect(c2.isItemChecked('a')).toBe(false);
    expect(c2.getItem('a').checkedAt).toBeNull();
    expect(c0.isItemChecked('a')).toBe(false);
  });

  it('数量3の持ち物も1タップでチェック済み', () => {
    const c = withItems().toggleItem('a', at(10));
    expect(c.getItem('a').quantity).toBe(3);
    expect(c.isItemChecked('a')).toBe(true);
    expect(c.checkedCount(DAY)).toBe(1);
  });

  it('何日経ってもチェック済みのまま（自動では外れない）', () => {
    const c = withItems().toggleItem('a', at(10));
    // 判定に now は使わない。30日後に別の操作をしてもチェックは残る
    const later = c.toggleItem('b', at(60 * 24 * 30));
    expect(later.isItemChecked('a')).toBe(true);
    expect(later.lastCheckedAt()).toEqual(at(60 * 24 * 30));
  });

  it('toggle は持ち物の updatedAt を更新するが、リストの updatedAt は変えない', () => {
    const c = withItems();
    const toggled = c.toggleItem('a', at(10));
    expect(toggled.getItem('a').updatedAt).toEqual(at(10));
    expect(toggled.updatedAt).toEqual(c.updatedAt);
  });

  it('チェックしても位置は動かない', () => {
    expect(ids(withItems().toggleItem('a', at(10)))).toEqual(['a', 'b', 'c']);
  });

  it('存在しない ID は ItemNotFoundError', () => {
    expect(() => withItems().toggleItem('zzz', at(10))).toThrow(ItemNotFoundError);
    expect(() => withItems().isItemChecked('zzz')).toThrow(ItemNotFoundError);
    expect(() => withItems().getItem('zzz')).toThrow(ItemNotFoundError);
  });
});

describe('reset', () => {
  it('reset 後は全件未チェック、lastCheckedAt() は null', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).reset(at(20));
    expect(c.lastResetAt).toEqual(at(20));
    expect(c.updatedAt).toEqual(at(20));
    expect(c.checkedCount(DAY)).toBe(0);
    expect(c.items.every((i) => !c.isItemChecked(i.id))).toBe(true);
    expect(c.lastCheckedAt()).toBeNull();
  });

  it('持ち物は書き換えない（checkedAt・updatedAt はそのまま）', () => {
    const before = withItems().toggleItem('a', at(10));
    const after = before.reset(at(20));
    expect(after.items).toEqual(before.items);
    expect(after.getItem('a').checkedAt).toEqual(at(10));
  });

  it('reset 後に再チェック → チェック済み（checkedAt > lastResetAt）', () => {
    const c = withItems().toggleItem('a', at(10)).reset(at(20)).toggleItem('a', at(21));
    expect(c.isItemChecked('a')).toBe(true);
    expect(c.lastCheckedAt()).toEqual(at(21));
  });

  it('reset 前にチェックされた（無効な）持ち物を toggle するとチェック済みになる', () => {
    const c = withItems().toggleItem('a', at(10)).reset(at(20));
    expect(c.toggleItem('a', at(21)).isItemChecked('a')).toBe(true);
  });

  it('reset と同時刻のチェックは無効（境界は <=）', () => {
    const snapshot = withItems().reset(at(20)).toSnapshot();
    const items = snapshot.items.map((i) => (i.id === 'a' ? { ...i, checkedAt: at(20) } : i));
    const c = Checklist.restore({ ...snapshot, items });
    expect(c.isItemChecked('a')).toBe(false);
    // 1ミリ秒後なら有効
    const items2 = snapshot.items.map((i) => (i.id === 'a' ? { ...i, checkedAt: new Date(at(20).getTime() + 1) } : i));
    expect(Checklist.restore({ ...snapshot, items: items2 }).isItemChecked('a')).toBe(true);
  });

  it('reset と同時刻に toggle してもチェック済みになる（checkedAt は lastResetAt + 1ms）', () => {
    const c = withItems().reset(at(20)).toggleItem('a', at(20));
    expect(c.isItemChecked('a')).toBe(true);
    expect(c.getItem('a').checkedAt).toEqual(new Date(at(20).getTime() + 1));
  });

  it('端末の時計がリセット時刻より遅れていても toggle でチェック済みになる', () => {
    // 例: 第2段階でパートナー端末の時計が進んでいて、リセット時刻が自分の now より未来
    const c = withItems().reset(at(30)).toggleItem('a', at(25));
    expect(c.isItemChecked('a')).toBe(true);
    expect(c.getItem('a').checkedAt).toEqual(new Date(at(30).getTime() + 1));
    expect(c.getItem('a').updatedAt).toEqual(new Date(at(30).getTime() + 1));
    expect(c.lastCheckedAt()).toEqual(new Date(at(30).getTime() + 1));
    expect(c.isReady(DAY)).toBe(false);
    // もう一度 toggle で外れる
    expect(c.toggleItem('a', at(26)).isItemChecked('a')).toBe(false);
  });

  it('時計が遅れていても、全部チェックすれば準備OK', () => {
    const c = withItems().reset(at(30));
    const done = ['a', 'b', 'c'].reduce((acc, id) => acc.toggleItem(id, at(10)), c);
    expect(done.isReady(DAY)).toBe(true);
  });

  it('now がリセット時刻より後なら checkedAt = now のまま', () => {
    const c = withItems().reset(at(20)).toggleItem('a', at(21));
    expect(c.getItem('a').checkedAt).toEqual(at(21));
  });

  it('空のリストも reset できる', () => {
    expect(empty().reset(at(5)).lastResetAt).toEqual(at(5));
  });

  it('相手の時計が進んでいて checkedAt が now より未来でも、reset で全件未チェックになる', () => {
    // 相手の端末（時計が10分進んでいる）が at(30) としてチェックし、自分が at(20) にリセットする
    const snapshot = withItems().toSnapshot();
    const items = snapshot.items.map((i) => (i.id === 'a' ? { ...i, checkedAt: at(30), checkedBy: 'm2' } : i));
    const c = Checklist.restore({ ...snapshot, items }).toggleItem('b', at(19), 'm1').reset(at(20), 'm1');
    expect(c.isItemChecked('a')).toBe(false);
    expect(c.isItemChecked('b')).toBe(false);
    expect(c.checkedCount(DAY)).toBe(0);
    expect(c.lastCheckedAt()).toBeNull();
    // リセット時刻は最大の checkedAt に繰り上がる。updatedAt は now のまま
    expect(c.lastResetAt).toEqual(at(30));
    expect(c.lastReset()).toEqual({ at: at(30), by: 'm1' });
    expect(c.updatedAt).toEqual(at(20));
    // 持ち物は書き換えない
    expect(c.getItem('a').checkedAt).toEqual(at(30));
    // リセット後にチェックすると lastResetAt + 1ms で付く
    const again = c.toggleItem('a', at(21));
    expect(again.isItemChecked('a')).toBe(true);
    expect(again.getItem('a').checkedAt).toEqual(new Date(at(30).getTime() + 1));
  });

  it('時計を戻す前のチェック（繰り上げたチェックを含む）も reset で外れる', () => {
    // at(30) にリセット → 時計が at(10) に戻った端末でチェック（at(30)+1ms に繰り上げ）→ 同じ端末で at(11) にリセット
    const checked = withItems().reset(at(30)).toggleItem('a', at(10)).toggleItem('b', at(10));
    expect(checked.checkedCount(DAY)).toBe(2);
    const c = checked.reset(at(11));
    expect(c.checkedCount(DAY)).toBe(0);
    expect(c.isReady(DAY)).toBe(false);
    expect(c.lastResetAt).toEqual(new Date(at(30).getTime() + 1));
    expect(c.updatedAt).toEqual(at(11));
  });

  it('checkedAt がすべて now 以前なら lastResetAt = now', () => {
    const c = withItems().toggleItem('a', at(10)).reset(at(20));
    expect(c.lastResetAt).toEqual(at(20));
  });
});

describe('リセットの「元に戻す」（5.12）', () => {
  /** a・b をチェックしてから m2 がリセットした（その前に m1 がリセット済み） */
  function resetOnce() {
    const before = withItems()
      .reset(at(5), 'm1')
      .toggleItem('a', at(6), 'm1')
      .toggleItem('b', at(7), 'm2');
    const after = before.reset(at(10), 'm2');
    return { before, after, undo: resetUndoOf(before, after) };
  }

  it('resetUndoOf はリセット前の lastResetAt・lastResetBy と、このリセットの時刻を持つ', () => {
    const { undo } = resetOnce();
    expect(undo.checklistId).toBe('c1');
    expect(undo.resetAt).toEqual(at(10));
    expect(undo.previousResetAt).toEqual(at(5));
    expect(undo.previousResetBy).toBe('m1');
    expect(undo.removedItems).toEqual([]);
  });

  it('元に戻すとリセット前のチェックが戻り、lastResetAt・lastResetBy も戻る。updatedAt は now', () => {
    const { after, undo } = resetOnce();
    expect(after.checkedCount(DAY)).toBe(0);
    const c = after.undoReset(undo, at(11));
    expect(c.isItemChecked('a')).toBe(true);
    expect(c.isItemChecked('b')).toBe(true);
    expect(c.isItemChecked('c')).toBe(false);
    expect(c.lastResetAt).toEqual(at(5));
    expect(c.lastResetBy).toBe('m1');
    expect(c.updatedAt).toEqual(at(11));
  });

  it('リセットのあとにしたチェックは残る（外したものは外れたまま）', () => {
    const { after, undo } = resetOnce();
    const changed = after.toggleItem('c', at(11), 'm1').toggleItem('a', at(12), 'm1').toggleItem('a', at(13), 'm1');
    const c = changed.undoReset(undo, at(14));
    expect(c.isItemChecked('c')).toBe(true);
    // a はリセットのあとにチェックして外したので、外れたまま（最後の操作を残す）
    expect(c.isItemChecked('a')).toBe(false);
    expect(c.isItemChecked('b')).toBe(true);
  });

  it('一度もリセットしていなかったリストは lastResetAt・lastResetBy が null に戻る', () => {
    const before = withItems().toggleItem('a', at(4), 'm1');
    const after = before.reset(at(5), 'm2');
    const c = after.undoReset(resetUndoOf(before, after), at(6));
    expect(c.lastResetAt).toBeNull();
    expect(c.lastResetBy).toBeNull();
    expect(c.isItemChecked('a')).toBe(true);
  });

  it('リセットで削除した今回だけの持ち物を並び順どおりに戻す', () => {
    const before = withItems()
      .addItem({ id: 'x', name: 'お弁当', onlyOn: LocalDate.of(2026, 11, 27) }, at(4))
      .moveItem('x', 1, at(5))
      .toggleItem('x', at(6));
    const after = before.reset(at(10), null, DAY);
    expect(ids(after)).toEqual(['a', 'b', 'c']);
    const undo = resetUndoOf(before, after);
    expect(undo.removedItems.map((i) => i.id)).toEqual(['x']);
    const c = after.undoReset(undo, at(11));
    expect(ids(c)).toEqual(['a', 'x', 'b', 'c']);
    expect(c.isItemChecked('x')).toBe(true);
  });

  it('戻す持ち物がすでにあれば足さない', () => {
    const before = withItems().addItem({ id: 'x', name: 'お弁当', onlyOn: LocalDate.of(2026, 11, 27) }, at(4));
    const after = before.reset(at(10), null, DAY);
    const undo = resetUndoOf(before, after);
    const readded = after.addItem({ id: 'x', name: 'お弁当' }, at(11));
    expect(ids(readded.undoReset(undo, at(12)))).toEqual(['a', 'b', 'c', 'x']);
  });

  it('その後に別のリセットがあったら ResetUndoUnavailableError', () => {
    const { after, undo } = resetOnce();
    const again = after.toggleItem('a', at(11)).reset(at(12), 'm1');
    expect(() => again.undoReset(undo, at(13))).toThrow(ResetUndoUnavailableError);
  });

  it('別のリストの記録なら DomainError', () => {
    const { undo } = resetOnce();
    const other = Checklist.create({ id: 'c2', name: '旅行', now: at(0) }).reset(at(10));
    expect(() => other.undoReset(undo, at(11))).toThrow(DomainError);
  });

  it('resetUndoOf はリセットしていないリスト・別のリストでは DomainError', () => {
    const c = withItems();
    expect(() => resetUndoOf(c, c)).toThrow(DomainError);
    expect(() => resetUndoOf(c, Checklist.create({ id: 'c2', name: '旅行', now: at(0) }).reset(at(1)))).toThrow(DomainError);
  });
});

describe('checkedCount / isReady', () => {
  it('0件なら isReady は false', () => {
    expect(empty().isReady(DAY)).toBe(false);
    expect(empty().checkedCount(DAY)).toBe(0);
  });

  it('全件チェックで true、1件でも未チェックなら false', () => {
    let c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11));
    expect(c.checkedCount(DAY)).toBe(2);
    expect(c.isReady(DAY)).toBe(false);
    c = c.toggleItem('c', at(12));
    expect(c.checkedCount(DAY)).toBe(3);
    expect(c.isReady(DAY)).toBe(true);
  });

  it('持ち物を追加すると false に戻る', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).toggleItem('c', at(12));
    expect(c.isReady(DAY)).toBe(true);
    expect(c.addItem({ id: 'd', name: '帽子' }, at(13)).isReady(DAY)).toBe(false);
  });

  it('reset すると false', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).toggleItem('c', at(12));
    expect(c.reset(at(13)).isReady(DAY)).toBe(false);
  });
});

describe('uncheckedItems（design.md 4.1）', () => {
  it('0件なら空', () => {
    expect(empty().uncheckedItems(DAY)).toEqual([]);
  });

  it('まだチェックしていない持ち物を並び順どおりに返す', () => {
    const c = withItems().toggleItem('b', at(10));
    expect(c.uncheckedItems(DAY).map((i) => i.id)).toEqual(['a', 'c']);
  });

  it('並べ替えた順に従う', () => {
    const c = withItems().moveItem('c', 0, at(10)).toggleItem('b', at(11));
    expect(c.uncheckedItems(DAY).map((i) => i.id)).toEqual(['c', 'a']);
  });

  it('全部チェックすると空、リセットすると全部に戻る（リセット前の古いチェックは数えない）', () => {
    const ready = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).toggleItem('c', at(12));
    expect(ready.uncheckedItems(DAY)).toEqual([]);
    expect(ready.reset(at(13)).uncheckedItems(DAY).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('チェックを外した持ち物は未チェックに戻る', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('a', at(11));
    expect(c.uncheckedItems(DAY).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('hasItemNamed（design.md 2.2・4.1 D2）', () => {
  it('同じ名前の持ち物があれば true、無ければ false', () => {
    expect(withItems().hasItemNamed('連絡帳')).toBe(true);
    expect(withItems().hasItemNamed('帽子')).toBe(false);
    expect(empty().hasItemNamed('連絡帳')).toBe(false);
  });

  it('前後・途中の空白、全角・半角、カタカナ・ひらがな、英字の大小は区別しない', () => {
    const c = withItems().addItem({ id: 'd', name: 'Tシャツ' }, at(4));
    expect(c.hasItemNamed('  連絡帳 ')).toBe(true);
    expect(c.hasItemNamed('たおる')).toBe(true);
    expect(c.hasItemNamed('ﾀｵﾙ')).toBe(true);
    expect(c.hasItemNamed('ｔ シャツ')).toBe(true);
  });

  it('一部だけ同じ名前は別のもの', () => {
    expect(withItems().hasItemNamed('着替え袋')).toBe(false);
    expect(withItems().hasItemNamed('着')).toBe(false);
  });

  it('数量は比べない（名前だけ）', () => {
    expect(withItems().hasItemNamed('着替え')).toBe(true);
  });

  it('exceptItemId の持ち物とは比べない（編集中の自分）', () => {
    expect(withItems().hasItemNamed('連絡帳', 'b')).toBe(false);
    const c = withItems().addItem({ id: 'd', name: 'れんらくちょう' }, at(4));
    expect(c.hasItemNamed('連絡帳', 'b')).toBe(false);
    expect(c.addItem({ id: 'e', name: '連絡帳' }, at(5)).hasItemNamed('連絡帳', 'b')).toBe(true);
  });

  it('空・空白だけの名前は false', () => {
    expect(withItems().hasItemNamed('')).toBe(false);
    expect(withItems().hasItemNamed('  　')).toBe(false);
  });
});

describe('hasItemNeededOn（design.md 5.10「AI の候補から追加」）', () => {
  // 2026-12-10 は木曜、2026-12-11 は金曜
  const THU = LocalDate.of(2026, 12, 10);
  const FRI = LocalDate.of(2026, 12, 11);
  const list = () =>
    withItems()
      .addItem({ id: 'd', name: '水筒' }, at(4))
      .addItem({ id: 'e', name: '体操服', weekdays: [5] }, at(5))
      .addItem({ id: 'f', name: 'お弁当', onlyOn: FRI }, at(6));

  it('毎日の持ち物は、どの日でもある（表記ゆれは hasItemNamed と同じく吸収する）', () => {
    expect(list().hasItemNeededOn('水筒', THU)).toBe(true);
    expect(list().hasItemNeededOn(' 水 筒 ', THU)).toBe(true);
    expect(list().hasItemNeededOn('ﾀｵﾙ', THU)).toBe(true);
  });

  it('曜日の持ち物は、その曜日だけ', () => {
    expect(list().hasItemNeededOn('体操服', FRI)).toBe(true);
    expect(list().hasItemNeededOn('体操服', THU)).toBe(false);
  });

  it('今回だけの持ち物は、その日付だけ（終わったもの・先の日のものは数えない）', () => {
    expect(list().hasItemNeededOn('お弁当', FRI)).toBe(true);
    expect(list().hasItemNeededOn('お弁当', THU)).toBe(false);
    expect(list().hasItemNeededOn('お弁当', FRI.plusDays(7))).toBe(false);
  });

  it('無い名前・空の名前は false', () => {
    expect(list().hasItemNeededOn('帽子', THU)).toBe(false);
    expect(list().hasItemNeededOn('', THU)).toBe(false);
    expect(list().hasItemNeededOn('  ', THU)).toBe(false);
  });
});

describe('lastCheckedAt', () => {
  it('チェックがなければ null', () => {
    expect(withItems().lastCheckedAt()).toBeNull();
  });

  it('複数チェック済みなら最新の時刻', () => {
    const c = withItems().toggleItem('b', at(12)).toggleItem('a', at(10)).toggleItem('c', at(11));
    expect(c.lastCheckedAt()).toEqual(at(12));
  });

  it('チェックを外した持ち物は対象外', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(12)).toggleItem('b', at(13));
    expect(c.lastCheckedAt()).toEqual(at(10));
  });

  it('reset より前のチェックは対象外', () => {
    const c = withItems().toggleItem('a', at(10)).reset(at(20)).toggleItem('b', at(15 + 10));
    expect(c.lastCheckedAt()).toEqual(at(25));
  });
});

describe('誰がチェック／リセットしたか（9.6）', () => {
  it('toggleItem(…, by) で checkedBy が入り、外すと null に戻る', () => {
    const checked = withItems().toggleItem('a', at(10), 'm1');
    expect(checked.getItem('a').checkedBy).toBe('m1');
    const unchecked = checked.toggleItem('a', at(11), 'm2');
    expect(unchecked.isItemChecked('a')).toBe(false);
    expect(unchecked.getItem('a').checkedBy).toBeNull();
  });

  it('toggleItem で by を省略すると checkedBy は null', () => {
    expect(withItems().toggleItem('a', at(10)).getItem('a').checkedBy).toBeNull();
  });

  it('リセット前の古いチェックを再チェックすると、新しい人で上書きされる', () => {
    const c = withItems().toggleItem('a', at(10), 'm1').reset(at(20)).toggleItem('a', at(21), 'm2');
    expect(c.getItem('a').checkedBy).toBe('m2');
    expect(c.checkOf('a')).toEqual({ at: at(21), by: 'm2' });
  });

  it('時計が遅れていても by は記録される（checkedAt は lastResetAt + 1ms）', () => {
    const c = withItems().reset(at(30), 'm1').toggleItem('a', at(25), 'm2');
    expect(c.checkOf('a')).toEqual({ at: new Date(at(30).getTime() + 1), by: 'm2' });
  });

  it('reset(now, by) で lastResetBy が入り、lastReset() が { at, by } を返す', () => {
    const c = withItems().reset(at(20), 'm1');
    expect(c.lastResetBy).toBe('m1');
    expect(c.lastReset()).toEqual({ at: at(20), by: 'm1' });
  });

  it('reset で by を省略すると lastResetBy は null（直前の記録も消える）', () => {
    const c = withItems().reset(at(20), 'm1').reset(at(21));
    expect(c.lastReset()).toEqual({ at: at(21), by: null });
  });

  it('reset は空の by を拒否する', () => {
    expect(() => withItems().reset(at(20), '')).toThrow(ValidationError);
  });

  it('リセットしていなければ lastReset() は null', () => {
    expect(withItems().lastReset()).toBeNull();
    expect(withItems().lastResetBy).toBeNull();
  });

  it('lastChecked() は最新のチェックの at と by を返す', () => {
    const c = withItems().toggleItem('a', at(10), 'm1').toggleItem('b', at(12), 'm2').toggleItem('c', at(11), 'm1');
    expect(c.lastChecked()).toEqual({ at: at(12), by: 'm2' });
    expect(c.lastCheckedAt()).toEqual(at(12));
  });

  it('lastChecked() はチェックがなければ null、リセット後も null', () => {
    expect(withItems().lastChecked()).toBeNull();
    const c = withItems().toggleItem('a', at(10), 'm1').reset(at(20), 'm2');
    expect(c.lastChecked()).toBeNull();
    expect(c.lastCheckedAt()).toBeNull();
  });

  it('lastChecked() は同時刻なら並び順で先の持ち物', () => {
    const c = withItems().toggleItem('c', at(10), 'mc').toggleItem('a', at(10), 'ma').toggleItem('b', at(10), 'mb');
    expect(c.lastChecked()).toEqual({ at: at(10), by: 'ma' });
    // 並べ替えると先頭が変わる
    expect(c.moveItem('b', 0, at(11)).lastChecked()).toEqual({ at: at(10), by: 'mb' });
  });

  it('lastChecked() の by は記録なしなら null', () => {
    expect(withItems().toggleItem('a', at(10)).lastChecked()).toEqual({ at: at(10), by: null });
  });

  it('checkOf() はチェック済みなら記録、未チェックなら null', () => {
    const c = withItems().toggleItem('a', at(10), 'm1');
    expect(c.checkOf('a')).toEqual({ at: at(10), by: 'm1' });
    expect(c.checkOf('b')).toBeNull();
  });

  it('checkOf() はリセット前の古いチェックなら null', () => {
    const c = withItems().toggleItem('a', at(10), 'm1').reset(at(20));
    expect(c.getItem('a').checkedAt).toEqual(at(10));
    expect(c.checkOf('a')).toBeNull();
  });

  it('checkOf() は存在しない持ち物なら ItemNotFoundError', () => {
    expect(() => withItems().checkOf('zzz')).toThrow(ItemNotFoundError);
  });

  it('返した記録の Date を書き換えてもリストは変わらない', () => {
    const c = withItems().reset(at(5), 'm2').toggleItem('a', at(10), 'm1');
    c.lastChecked()?.at.setFullYear(2000);
    c.checkOf('a')?.at.setFullYear(2000);
    c.lastReset()?.at.setFullYear(2000);
    expect(c.lastCheckedAt()).toEqual(at(10));
    expect(c.lastResetAt).toEqual(at(5));
  });

  it('checkedBy / lastResetBy は toSnapshot → restore で保たれる', () => {
    const c = withItems().reset(at(5), 'm2').toggleItem('a', at(10), 'm1');
    const snapshot = c.toSnapshot();
    expect(snapshot.lastResetBy).toBe('m2');
    expect(snapshot.items[0]?.checkedBy).toBe('m1');
    expect(Checklist.restore(snapshot).toSnapshot()).toEqual(snapshot);
  });

  it('restore: lastResetAt が null なのに lastResetBy があればエラー（field: lastResetBy）', () => {
    const base = withItems().toSnapshot();
    expect(() => Checklist.restore({ ...base, lastResetBy: 'm1' })).toThrow(
      expect.objectContaining({ field: 'lastResetBy' }),
    );
    expect(() => Checklist.restore({ ...base, lastResetAt: at(5), lastResetBy: '' })).toThrow(ValidationError);
    expect(Checklist.restore({ ...base, lastResetAt: at(5), lastResetBy: 'm1' }).lastResetBy).toBe('m1');
  });

  it('restore: checkedAt が null なのに checkedBy がある持ち物があればエラー', () => {
    const base = withItems().toSnapshot();
    const items = base.items.map((i) => (i.id === 'a' ? { ...i, checkedBy: 'm1' } : i));
    expect(() => Checklist.restore({ ...base, items })).toThrow(expect.objectContaining({ field: 'checkedBy' }));
  });
});

describe('アイコン（5.7）', () => {
  it('addItem で icon を指定できる。省略時は null', () => {
    const c = empty()
      .addItem({ id: 'a', name: 'Tシャツ', icon: 'tshirt' }, at(1))
      .addItem({ id: 'b', name: '連絡帳' }, at(2));
    expect(c.getItem('a').icon).toBe('tshirt');
    expect(c.getItem('b').icon).toBeNull();
    expect(() => empty().addItem({ id: 'a', name: 'x', icon: 'NG' }, at(1))).toThrow(ValidationError);
  });

  it('updateItem で icon を変更・null にできる。リストの updatedAt は変えない', () => {
    const c = withItems();
    const withIcon = c.updateItem('a', { icon: 'long-sleeve' }, at(10));
    expect(withIcon.getItem('a').icon).toBe('long-sleeve');
    expect(withIcon.getItem('a').updatedAt).toEqual(at(10));
    expect(withIcon.updatedAt).toEqual(c.updatedAt);
    const cleared = withIcon.updateItem('a', { icon: null }, at(11));
    expect(cleared.getItem('a').icon).toBeNull();
    expect(cleared.getItem('a').updatedAt).toEqual(at(11));
  });

  it('updateItem: icon が undefined なら変えない、同じ値なら自身を返す', () => {
    const c = withItems().updateItem('a', { icon: 'socks' }, at(10));
    expect(c.updateItem('a', { name: 'くつした' }, at(11)).getItem('a').icon).toBe('socks');
    expect(c.updateItem('a', { icon: 'socks' }, at(11))).toBe(c);
    expect(withItems().updateItem('a', { icon: null }, at(11)).getItem('a').updatedAt).toEqual(at(1));
  });

  it('名前・数量・アイコンを一度に変更できる', () => {
    const c = withItems().updateItem('a', { name: '靴下', quantity: 2, icon: 'socks' }, at(10));
    expect(c.getItem('a').label).toBe('靴下 ×2');
    expect(c.getItem('a').icon).toBe('socks');
  });

  it('不正な icon は ValidationError で、元のリストは変わらない', () => {
    const c = withItems();
    expect(() => c.updateItem('a', { icon: 'Socks' }, at(10))).toThrow(ValidationError);
    expect(c.getItem('a').icon).toBeNull();
  });

  it('toSnapshot → restore でアイコンが残る', () => {
    const c = withItems().updateItem('b', { icon: 'contact-book' }, at(10));
    expect(Checklist.restore(c.toSnapshot()).getItem('b').icon).toBe('contact-book');
  });
});

describe('曜日ごとの持ち物（5.9）', () => {
  // 2026-12-07 は月曜、12-08 は火曜
  const MON = LocalDate.of(2026, 12, 7);
  const TUE = LocalDate.of(2026, 12, 8);

  /** a 着替え（毎日）, b シーツ（月）, c タオル（毎日） */
  function weekly(): Checklist {
    return withItems().updateItem('b', { weekdays: [1] }, at(4));
  }

  it('addItem で weekdays を指定できる。省略時は null（毎日）', () => {
    const c = empty()
      .addItem({ id: 'a', name: 'シーツ', weekdays: [5, 1] }, at(1))
      .addItem({ id: 'b', name: '連絡帳' }, at(2));
    expect(c.getItem('a').weekdays).toEqual([1, 5]);
    expect(c.getItem('b').weekdays).toBeNull();
    expect(() => empty().addItem({ id: 'a', name: 'x', weekdays: [9] }, at(1))).toThrow(ValidationError);
  });

  it('updateItem で weekdays を変更・null にできる。undefined なら変えない、同じ値なら自身を返す', () => {
    const c = weekly();
    expect(c.getItem('b').weekdays).toEqual([1]);
    expect(c.getItem('b').updatedAt).toEqual(at(4));
    expect(c.updateItem('b', { name: 'お昼寝シーツ' }, at(5)).getItem('b').weekdays).toEqual([1]);
    expect(c.updateItem('b', { weekdays: [1] }, at(5))).toBe(c);
    expect(c.updateItem('b', { weekdays: null }, at(5)).getItem('b').weekdays).toBeNull();
    expect(() => c.updateItem('b', { weekdays: [7] }, at(5))).toThrow(ValidationError);
    expect(c.getItem('b').weekdays).toEqual([1]);
  });

  it('isItemNeededOn / neededCount: 対象日に使う持ち物だけ数える', () => {
    const c = weekly();
    expect(c.isItemNeededOn('b', MON)).toBe(true);
    expect(c.isItemNeededOn('b', TUE)).toBe(false);
    expect(c.isItemNeededOn('a', TUE)).toBe(true);
    expect(c.neededCount(MON)).toBe(3);
    expect(c.neededCount(TUE)).toBe(2);
  });

  it('checkedCount: 対象日に使わない持ち物はチェックしていても数えない', () => {
    const c = weekly().toggleItem('b', at(10)).toggleItem('a', at(11));
    expect(c.checkedCount(MON)).toBe(2);
    expect(c.checkedCount(TUE)).toBe(1);
  });

  it('isReady: 対象日に使う持ち物が全部チェック済みなら準備OK（使わない持ち物は未チェックでもよい）', () => {
    const c = weekly().toggleItem('a', at(10)).toggleItem('c', at(11));
    expect(c.isReady(TUE)).toBe(true);
    expect(c.isReady(MON)).toBe(false);
    expect(c.toggleItem('b', at(12)).isReady(MON)).toBe(true);
  });

  it('isReady: 対象日に使う持ち物が0件なら準備OKにしない', () => {
    const c = empty().addItem({ id: 'a', name: 'シーツ', weekdays: [1] }, at(1)).toggleItem('a', at(2));
    expect(c.neededCount(TUE)).toBe(0);
    expect(c.isReady(TUE)).toBe(false);
    expect(c.isReady(MON)).toBe(true);
  });

  it('uncheckedItems: 対象日に使う未チェックの持ち物だけを並び順どおりに返す', () => {
    const c = weekly().toggleItem('a', at(10));
    expect(c.uncheckedItems(MON).map((i) => i.id)).toEqual(['b', 'c']);
    expect(c.uncheckedItems(TUE).map((i) => i.id)).toEqual(['c']);
  });

  it('使わない持ち物もチェック・リセットできる（チェックは対象日に関係なく記録する）', () => {
    const c = weekly().toggleItem('b', at(10));
    expect(c.isItemChecked('b')).toBe(true);
    expect(c.reset(at(11)).isItemChecked('b')).toBe(false);
  });

  it('allCheckedCount: 対象日に関係なくチェック済みの数（リセットで外れる数）', () => {
    const c = weekly().toggleItem('b', at(10)).toggleItem('a', at(11));
    expect(c.allCheckedCount()).toBe(2);
    expect(c.checkedCount(TUE)).toBe(1);
    expect(c.reset(at(12)).allCheckedCount()).toBe(0);
    expect(empty().allCheckedCount()).toBe(0);
  });

  it('hasScheduledItems: 曜日付きの持ち物が1件でもあれば true', () => {
    expect(withItems().hasScheduledItems()).toBe(false);
    expect(weekly().hasScheduledItems()).toBe(true);
    expect(weekly().updateItem('b', { weekdays: null }, at(5)).hasScheduledItems()).toBe(false);
  });

  it('toSnapshot → restore で曜日が残る', () => {
    expect(Checklist.restore(weekly().toSnapshot()).getItem('b').weekdays).toEqual([1]);
  });
});

describe('今回だけの持ち物（5.10）', () => {
  const D9 = LocalDate.of(2026, 12, 9);
  const D10 = LocalDate.of(2026, 12, 10);
  const D11 = LocalDate.of(2026, 12, 11);

  /** a 着替え（毎日）, b 連絡帳（12/10 だけ）, c タオル（毎日）, d シーツ（月曜） */
  function oneOff(): Checklist {
    return withItems()
      .updateItem('b', { onlyOn: D10 }, at(4))
      .addItem({ id: 'd', name: 'シーツ', weekdays: [1] }, at(5));
  }

  it('addItem で日付を付けられる。曜日と両方は ValidationError で、リストは変わらない', () => {
    const c = empty().addItem({ id: 'a', name: 'お弁当', onlyOn: D10 }, at(1));
    expect(c.getItem('a').onlyOn).toBe(D10);
    expect(() => c.addItem({ id: 'b', name: 'x', weekdays: [1], onlyOn: D10 }, at(2))).toThrow(
      expect.objectContaining({ field: 'onlyOn' }),
    );
    expect(c.items).toHaveLength(1);
  });

  it('updateItem: 日付だけを指定すると曜日は今のまま。曜日付きの持ち物に日付だけを付けると ValidationError', () => {
    const c = oneOff();
    expect(c.updateItem('b', { onlyOn: D11 }, at(6)).getItem('b').onlyOn).toBe(D11);
    expect(c.updateItem('b', { onlyOn: null }, at(6)).getItem('b').onlyOn).toBeNull();
    expect(c.updateItem('b', { onlyOn: LocalDate.of(2026, 12, 10) }, at(6))).toBe(c);
    expect(() => c.updateItem('d', { onlyOn: D10 }, at(6))).toThrow(expect.objectContaining({ field: 'onlyOn' }));
    expect(() => c.updateItem('b', { weekdays: [1] }, at(6))).toThrow(expect.objectContaining({ field: 'onlyOn' }));
  });

  it('updateItem: 曜日と日付を一緒に指定して、曜日から日付へ・日付から曜日へ変えられる', () => {
    const c = oneOff();
    const toDate = c.updateItem('d', { weekdays: null, onlyOn: D11 }, at(6)).getItem('d');
    expect([toDate.weekdays, toDate.onlyOn]).toEqual([null, D11]);
    const toWeekday = c.updateItem('b', { weekdays: [3], onlyOn: null }, at(6)).getItem('b');
    expect([toWeekday.weekdays, toWeekday.onlyOn]).toEqual([[3], null]);
    expect(c.updateItem('b', { name: 'れんらくちょう' }, at(6)).getItem('b').onlyOn).toBe(D10);
  });

  it('itemsShownOn: 今回だけの持ち物はその日だけ。曜日の持ち物は使わない日も含む（並び順どおり）', () => {
    const c = oneOff();
    expect(c.itemsShownOn(D9).map((i) => i.id)).toEqual(['a', 'c', 'd']);
    expect(c.itemsShownOn(D10).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(c.itemsShownOn(D11).map((i) => i.id)).toEqual(['a', 'c', 'd']);
  });

  it('数える系: 今回だけの持ち物はその日だけ数える', () => {
    const c = oneOff().toggleItem('a', at(10)).toggleItem('c', at(11));
    expect(c.neededCount(D9)).toBe(2);
    expect(c.neededCount(D10)).toBe(3);
    expect(c.isReady(D9)).toBe(true);
    expect(c.isReady(D10)).toBe(false);
    expect(c.uncheckedItems(D10).map((i) => i.id)).toEqual(['b']);
    const done = c.toggleItem('b', at(12));
    expect(done.checkedCount(D10)).toBe(3);
    expect(done.isReady(D10)).toBe(true);
    expect(done.checkedCount(D11)).toBe(2);
  });

  it('currentItems / expiredItems: 日付が day より前のものが「終わった持ち物」', () => {
    const c = oneOff();
    expect(c.currentItems(D10).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(c.expiredItems(D10)).toEqual([]);
    expect(c.currentItems(D11).map((i) => i.id)).toEqual(['a', 'c', 'd']);
    expect(c.expiredItems(D11).map((i) => i.id)).toEqual(['b']);
    expect(c.currentItems(D9).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('reset に day を渡すと、終わった持ち物だけを削除してチェックを外す', () => {
    const c = oneOff()
      .addItem({ id: 'e', name: '絵の具', onlyOn: D11 }, at(6))
      .toggleItem('a', at(10))
      .toggleItem('b', at(11));
    const r = c.reset(at(20), 'm1', D11);
    expect(ids(r)).toEqual(['a', 'c', 'd', 'e']);
    expect(r.allCheckedCount()).toBe(0);
    expect(r.lastReset()).toEqual({ at: at(20), by: 'm1' });
    expect(r.updatedAt).toEqual(at(20));
  });

  it('reset: 対象日と同じ日・後の日の今回だけの持ち物は残す', () => {
    const c = oneOff();
    expect(ids(c.reset(at(20), null, D10))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(c.reset(at(20), null, D9))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('reset: lastResetAt は削除する持ち物の checkedAt も含めて求める', () => {
    const c = oneOff().toggleItem('b', at(30)); // 未来のチェック（相手の時計が進んでいた等）
    const r = c.reset(at(20), null, D11);
    expect(ids(r)).toEqual(['a', 'c', 'd']);
    expect(r.lastReset()?.at).toEqual(at(30));
  });

  it('reset: day を省略すると削除しない', () => {
    expect(ids(oneOff().reset(at(20)))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('hasScheduledItems: 日付の付いた持ち物があれば true', () => {
    expect(withItems().updateItem('b', { onlyOn: D10 }, at(4)).hasScheduledItems()).toBe(true);
  });

  it('toSnapshot → restore で日付が残る。曜日と両方ある保存データは ValidationError', () => {
    const snapshot = oneOff().toSnapshot();
    expect(Checklist.restore(snapshot).getItem('b').onlyOn?.equals(D10)).toBe(true);
    const broken = { ...snapshot, items: snapshot.items.map((i) => (i.id === 'b' ? { ...i, weekdays: [1] } : i)) };
    expect(() => Checklist.restore(broken)).toThrow(ValidationError);
  });
});

describe('duplicate（5.5）', () => {
  function counter(prefix = 'n'): () => string {
    let n = 0;
    return () => `${prefix}${++n}`;
  }

  /** a, c をチェック → リセット → b をチェック（チェック・リセット・誰がが入ったリスト） */
  function used(): Checklist {
    return withItems()
      .toggleItem('a', at(10), 'm1')
      .toggleItem('c', at(11), 'm2')
      .reset(at(12), 'm1')
      .toggleItem('b', at(13), 'm2');
  }

  it('持ち物の名前・数量・並び順をコピーし、ID は全部新しい', () => {
    const source = withItems().moveItem('c', 0, at(4)); // c, a, b（sortOrder 0, 1000, 2000）
    const copy = source.duplicate({ newId: 'c2', newName: '保育園のコピー', newItemId: counter() }, at(20));
    expect(copy.id).toBe('c2');
    expect(copy.name).toBe('保育園のコピー');
    expect(copy.items.map((i) => [i.name, i.quantity, i.sortOrder])).toEqual(
      source.items.map((i) => [i.name, i.quantity, i.sortOrder]),
    );
    expect(ids(copy)).toEqual(['n1', 'n2', 'n3']);
    expect(orders(copy)).toEqual(orders(source));
  });

  it('アイコンもコピーする（5.7）', () => {
    const source = withItems().updateItem('a', { icon: 'tshirt' }, at(4)).updateItem('c', { icon: 'loop-towel' }, at(4));
    const copy = source.duplicate({ newId: 'c2', newName: 'x', newItemId: counter() }, at(20));
    expect(copy.items.map((i) => i.icon)).toEqual(['tshirt', null, 'loop-towel']);
  });

  it('曜日もコピーする（5.9）', () => {
    const source = withItems().updateItem('b', { weekdays: [1, 4] }, at(4));
    const copy = source.duplicate({ newId: 'c2', newName: 'x', newItemId: counter() }, at(20));
    expect(copy.items.map((i) => i.weekdays)).toEqual([null, [1, 4], null]);
  });

  it('今回だけの日付もコピーする（終わったものも。5.10）', () => {
    const d = LocalDate.of(2026, 12, 10);
    const source = withItems().updateItem('c', { onlyOn: d }, at(4));
    const copy = source.duplicate({ newId: 'c2', newName: 'x', newItemId: counter() }, at(20));
    expect(copy.items.map((i) => i.onlyOn)).toEqual([null, null, d]);
  });

  it('ID はすべて元と異なり、重ならない', () => {
    const source = withItems();
    const copy = source.duplicate({ newId: 'c2', newName: 'x', newItemId: counter() }, at(20));
    const all = [copy.id, ...ids(copy)];
    expect(new Set(all).size).toBe(all.length);
    for (const id of all) expect([source.id, ...ids(source)]).not.toContain(id);
  });

  it('元がチェック済み・リセット済みでも、すべて未チェック・リセットなし・誰がも null', () => {
    const source = used();
    expect(source.checkedCount(DAY)).toBe(1);
    const copy = source.duplicate({ newId: 'c2', newName: '保育園', newItemId: counter() }, at(20));
    expect(copy.checkedCount(DAY)).toBe(0);
    expect(copy.isReady(DAY)).toBe(false);
    expect(copy.lastResetAt).toBeNull();
    expect(copy.lastResetBy).toBeNull();
    expect(copy.lastReset()).toBeNull();
    expect(copy.lastCheckedAt()).toBeNull();
    for (const item of copy.items) {
      expect(item.checkedAt).toBeNull();
      expect(item.checkedBy).toBeNull();
    }
  });

  it('createdAt / updatedAt はリスト・持ち物とも now', () => {
    const copy = used().duplicate({ newId: 'c2', newName: '保育園', newItemId: counter() }, at(20));
    expect(copy.createdAt).toEqual(at(20));
    expect(copy.updatedAt).toEqual(at(20));
    for (const item of copy.items) {
      expect(item.createdAt).toEqual(at(20));
      expect(item.updatedAt).toEqual(at(20));
    }
  });

  it('元のリストは変わらない', () => {
    const source = used();
    const before = source.toSnapshot();
    source.duplicate({ newId: 'c2', newName: '保育園', newItemId: counter() }, at(20));
    expect(source.toSnapshot()).toEqual(before);
  });

  it('複製したリストはチェックでき、元のリストに影響しない', () => {
    const source = withItems();
    const copy = source.duplicate({ newId: 'c2', newName: '旅行', newItemId: counter() }, at(20));
    const checked = copy.toggleItem('n1', at(21));
    expect(checked.isItemChecked('n1')).toBe(true);
    expect(source.checkedCount(DAY)).toBe(0);
  });

  it('持ち物0件のリストも複製できる（採番は呼ばない）', () => {
    const newItemId = counter();
    const copy = empty().duplicate({ newId: 'c2', newName: '空', newItemId }, at(20));
    expect(copy.items).toEqual([]);
    expect(copy.name).toBe('空');
    expect(newItemId()).toBe('n1');
  });

  it('名前は create と同じく検証する（前後の空白を除去、空・31文字以上は ValidationError）', () => {
    const source = withItems();
    const dup = (newName: string) => source.duplicate({ newId: 'c2', newName, newItemId: counter() }, at(20));
    expect(dup('  旅行 ').name).toBe('旅行');
    expect(dup('a'.repeat(30)).name).toHaveLength(30);
    expect(() => dup('   ')).toThrow(ValidationError);
    expect(() => dup('a'.repeat(31))).toThrow(ValidationError);
    expect(dup(source.name).name).toBe('保育園'); // 元と同じ名前も許す
  });

  it('不正な ID・日時は ValidationError、採番した持ち物の ID が重なれば DomainError', () => {
    const source = withItems();
    expect(() => source.duplicate({ newId: ' ', newName: 'x', newItemId: counter() }, at(20))).toThrow(ValidationError);
    expect(() => source.duplicate({ newId: 'c2', newName: 'x', newItemId: () => '' }, at(20))).toThrow(ValidationError);
    expect(() => source.duplicate({ newId: 'c2', newName: 'x', newItemId: counter() }, new Date(NaN))).toThrow(
      ValidationError,
    );
    expect(() => source.duplicate({ newId: 'c2', newName: 'x', newItemId: () => 'same' }, at(20))).toThrow(DomainError);
  });

  it('スナップショットの往復で同じになる', () => {
    const copy = used().duplicate({ newId: 'c2', newName: '保育園', newItemId: counter() }, at(20));
    expect(Checklist.restore(copy.toSnapshot()).toSnapshot()).toEqual(copy.toSnapshot());
  });
});

describe('defaultDuplicateName（5.5）', () => {
  it('「〇〇のコピー」', () => {
    expect(defaultDuplicateName('旅行')).toBe('旅行のコピー');
    expect(defaultDuplicateName('旅行のコピー')).toBe('旅行のコピーのコピー');
  });

  it('30文字に収まるよう元の名前を切り詰める（26文字まで）', () => {
    expect(defaultDuplicateName('あ'.repeat(26))).toBe(`${'あ'.repeat(26)}のコピー`);
    expect(defaultDuplicateName('あ'.repeat(27))).toBe(`${'あ'.repeat(26)}のコピー`);
    const long = 'い'.repeat(30);
    expect([...defaultDuplicateName(long)]).toHaveLength(30);
    expect(defaultDuplicateName(long)).toBe(`${'い'.repeat(26)}のコピー`);
  });

  it('文字数はコードポイントで数える（絵文字を途中で切らない）。結果はリスト名として有効', () => {
    const name = '🎒'.repeat(30); // 30コードポイント・60 UTF-16 単位
    const result = defaultDuplicateName(name);
    expect(result).toBe(`${'🎒'.repeat(26)}のコピー`);
    expect(() => Checklist.create({ id: 'c', name: result, now: at(0) })).not.toThrow();
  });

  it('前後の空白は除く', () => {
    expect(defaultDuplicateName(' 旅行 ')).toBe('旅行のコピー');
  });
});

describe('restore / toSnapshot', () => {
  it('toSnapshot → restore で同じ内容に戻る', () => {
    const c = withItems().toggleItem('a', at(10)).reset(at(20)).toggleItem('b', at(21)).moveItem('c', 0, at(22));
    const restored = Checklist.restore(c.toSnapshot());
    expect(restored.toSnapshot()).toEqual(c.toSnapshot());
    expect(restored.isItemChecked('a')).toBe(false);
    expect(restored.isItemChecked('b')).toBe(true);
    expect(ids(restored)).toEqual(['c', 'a', 'b']);
  });

  it('restore は時刻を更新しない', () => {
    const snapshot = withItems().toSnapshot();
    const restored = Checklist.restore(snapshot);
    expect(restored.createdAt).toEqual(at(0));
    expect(restored.updatedAt).toEqual(at(3));
  });

  it('restore は items を sortOrder 順に並べる', () => {
    const snapshot = withItems().toSnapshot();
    const shuffled = { ...snapshot, items: [snapshot.items[2], snapshot.items[0], snapshot.items[1]] as ChecklistSnapshot['items'] };
    expect(ids(Checklist.restore(shuffled))).toEqual(['a', 'b', 'c']);
  });

  it('toSnapshot の値を書き換えても元のリストは変わらない', () => {
    const c = withItems();
    const snapshot = c.toSnapshot();
    snapshot.items.pop();
    snapshot.createdAt.setFullYear(2000);
    expect(c.items).toHaveLength(3);
    expect(c.createdAt).toEqual(at(0));
  });

  it('不正なデータは ValidationError', () => {
    const base = withItems().toSnapshot();
    expect(() => Checklist.restore({ ...base, name: '' })).toThrow(ValidationError);
    expect(() => Checklist.restore({ ...base, id: '' })).toThrow(ValidationError);
    expect(() => Checklist.restore({ ...base, lastResetAt: new Date('x') })).toThrow(ValidationError);
    expect(() => Checklist.restore({ ...base, updatedAt: new Date('x') })).toThrow(ValidationError);
    expect(() => Checklist.restore({ ...base, items: null as unknown as [] })).toThrow(ValidationError);
    const badItem = { ...base, items: [{ ...base.items[0]!, quantity: 0 }] };
    expect(() => Checklist.restore(badItem)).toThrow(ValidationError);
  });

  it('持ち物の ID 重複は ValidationError', () => {
    const base = withItems().toSnapshot();
    expect(() => Checklist.restore({ ...base, items: [base.items[0]!, base.items[0]!] })).toThrow(ValidationError);
  });
});

describe('一覧の並び順 sortOrder（5.11）', () => {
  it('作成時の既定は 1000、指定した値を持つ。有限でない値は ValidationError', () => {
    expect(empty().sortOrder).toBe(1000);
    expect(Checklist.create({ id: 'c1', name: '保育園', now: at(0), sortOrder: 3500 }).sortOrder).toBe(3500);
    expect(Checklist.create({ id: 'c1', name: '保育園', now: at(0), sortOrder: -500.5 }).sortOrder).toBe(-500.5);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => Checklist.create({ id: 'c1', name: '保育園', now: at(0), sortOrder: bad })).toThrow(
        expect.objectContaining({ field: 'sortOrder' }),
      );
    }
  });

  it('スナップショットで往復し、不正な値の復元は ValidationError', () => {
    const c = withItems().withSortOrder(2500, at(9));
    const snapshot = c.toSnapshot();
    expect(snapshot.sortOrder).toBe(2500);
    expect(Checklist.restore(snapshot).sortOrder).toBe(2500);
    expect(() => Checklist.restore({ ...snapshot, sortOrder: Number.NaN })).toThrow(ValidationError);
    expect(() => Checklist.restore({ ...snapshot, sortOrder: '1000' as unknown as number })).toThrow(ValidationError);
  });

  it('withSortOrder: 変えたら updatedAt が進み、同じ値なら自身。持ち物とチェックはそのまま', () => {
    const c = withItems().toggleItem('a', at(5), null);
    const moved = c.withSortOrder(500, at(30));
    expect(moved.sortOrder).toBe(500);
    expect(moved.updatedAt).toEqual(at(30));
    expect(moved.createdAt).toEqual(c.createdAt);
    expect(ids(moved)).toEqual(ids(c));
    expect(moved.isItemChecked('a')).toBe(true);
    expect(c.withSortOrder(1000, at(30))).toBe(c);
    expect(() => c.withSortOrder(Number.NaN, at(30))).toThrow(ValidationError);
  });

  it('ほかの変更では並び順を保つ', () => {
    const c = withItems().withSortOrder(7000, at(9));
    expect(c.rename('園', at(10)).sortOrder).toBe(7000);
    expect(c.toggleItem('a', at(10), null).sortOrder).toBe(7000);
    expect(c.reset(at(11)).sortOrder).toBe(7000);
    expect(c.moveItem('c', 0, at(12)).sortOrder).toBe(7000);
  });

  it('duplicate: 指定した並び順で作る。省略時は元と同じ値', () => {
    let n = 0;
    const newItemId = () => `n${++n}`;
    const source = withItems().withSortOrder(2000, at(9));
    expect(source.duplicate({ newId: 'c2', newName: 'コピー', newItemId, sortOrder: 9000 }, at(20)).sortOrder).toBe(9000);
    expect(source.duplicate({ newId: 'c3', newName: 'コピー', newItemId }, at(20)).sortOrder).toBe(2000);
  });
});

describe('1回だけスキップ（5.13）', () => {
  it('スキップした持ち物は数から外れ、残りを全部チェックすると準備OK。記録（いつ・誰が）が残る', () => {
    const c = withItems().skipItem('b', at(5), 'm1').toggleItem('a', at(6)).toggleItem('c', at(7));
    expect(c.isItemSkipped('b')).toBe(true);
    expect(c.isItemChecked('b')).toBe(false);
    expect(c.neededCount(DAY)).toBe(2);
    expect(c.checkedCount(DAY)).toBe(2);
    expect(c.isReady(DAY)).toBe(true);
    expect(c.uncheckedItems(DAY)).toEqual([]);
    expect(c.allSkippedCount()).toBe(1);
    expect(c.skipOf('b')).toEqual({ at: at(5), by: 'm1' });
    expect(c.skipOf('a')).toBeNull();
    // 持ち物の updatedAt はスキップした時刻（チェックと同じく、リストの updatedAt は変えない）
    expect(c.getItem('b').updatedAt).toEqual(at(5));
  });

  it('全部スキップして使う持ち物が0件なら準備OKにしない', () => {
    const c = withItems().skipItem('a', at(5)).skipItem('b', at(5)).skipItem('c', at(5));
    expect(c.neededCount(DAY)).toBe(0);
    expect(c.isReady(DAY)).toBe(false);
  });

  it('チェック済みの持ち物をスキップするとチェックは外れる。スキップ中をタップするとチェック済みになる', () => {
    const checked = withItems().toggleItem('a', at(5), 'm1');
    const skipped = checked.skipItem('a', at(6), 'm2');
    expect(skipped.isItemChecked('a')).toBe(false);
    expect(skipped.isItemSkipped('a')).toBe(true);
    expect(skipped.getItem('a').checkedBy).toBeNull();
    const tapped = skipped.toggleItem('a', at(7), 'm1');
    expect(tapped.isItemChecked('a')).toBe(true);
    expect(tapped.isItemSkipped('a')).toBe(false);
    expect(tapped.getItem('a').skippedAt).toBeNull();
  });

  it('スキップをやめると元の未チェックに戻る。スキップ中でなければ同じインスタンス', () => {
    const skipped = withItems().skipItem('b', at(5));
    const unskipped = skipped.unskipItem('b', at(6));
    expect(unskipped.isItemSkipped('b')).toBe(false);
    expect(unskipped.neededCount(DAY)).toBe(3);
    expect(unskipped.getItem('b').updatedAt).toEqual(at(6));
    expect(unskipped.unskipItem('b', at(7))).toBe(unskipped);
    expect(skipped.skipItem('b', at(8))).toBe(skipped);
  });

  it('リセットで外れる。端末の時計が進んでいたスキップも外れる。元に戻すとスキップも戻る', () => {
    const before = withItems().skipItem('b', at(30)).toggleItem('a', at(6));
    const after = before.reset(at(10), 'm1');
    expect(after.isItemSkipped('b')).toBe(false);
    expect(after.lastResetAt).toEqual(at(30));
    expect(after.allSkippedCount()).toBe(0);
    const undone = after.undoReset(resetUndoOf(before, after), at(11));
    expect(undone.isItemSkipped('b')).toBe(true);
    expect(undone.isItemChecked('a')).toBe(true);
  });

  it('端末の時計が遅れていて now <= lastResetAt でも、スキップは lastResetAt より後になる', () => {
    const c = withItems().reset(at(10)).skipItem('a', at(9));
    expect(c.getItem('a').skippedAt).toEqual(new Date(at(10).getTime() + 1));
    expect(c.isItemSkipped('a')).toBe(true);
  });

  it('チェックとスキップの両方が有効なとき（古いアプリが保存した）は、時刻が後の方を正とする', () => {
    const snapshot = withItems().toSnapshot();
    const both = (checkedAt: Date, skippedAt: Date) =>
      Checklist.restore({
        ...snapshot,
        items: snapshot.items.map((i) => (i.id === 'a' ? { ...i, checkedAt, skippedAt } : i)),
      });
    const checkLater = both(at(8), at(7));
    expect(checkLater.isItemChecked('a')).toBe(true);
    expect(checkLater.isItemSkipped('a')).toBe(false);
    const skipLater = both(at(7), at(8));
    expect(skipLater.isItemChecked('a')).toBe(false);
    expect(skipLater.isItemSkipped('a')).toBe(true);
    // 同時刻はチェック
    expect(both(at(7), at(7)).isItemChecked('a')).toBe(true);
  });

  it('使わない日の持ち物・スキップは数えない。restore はスキップした人だけの記録を拒否する', () => {
    const c = withItems().addItem({ id: 'e', name: '体操服', weekdays: [1] }, at(4)).skipItem('e', at(5));
    expect(c.neededCount(DAY)).toBe(3);
    const snapshot = withItems().toSnapshot();
    expect(() =>
      Checklist.restore({ ...snapshot, items: snapshot.items.map((i) => ({ ...i, skippedBy: 'm1' })) }),
    ).toThrow(ValidationError);
    expect(() => withItems().skipItem('zz', at(5))).toThrow(ItemNotFoundError);
  });

  it('複製（5.5）はスキップをコピーしない', () => {
    const c = withItems().skipItem('a', at(5));
    let n = 0;
    const copy = c.duplicate({ newId: 'c2', newName: 'コピー', newItemId: () => `n${++n}` }, at(6));
    expect(copy.items.every((i) => i.skippedAt === null)).toBe(true);
  });
});

describe('準備OKになった時刻 readyAt（5.19）', () => {
  it('使う持ち物のチェック・スキップのうち、いちばん新しい時刻。準備OKでなければ null', () => {
    const almost = withItems().toggleItem('a', at(10)).toggleItem('b', at(12));
    expect(almost.readyAt(DAY)).toBeNull();
    expect(almost.toggleItem('c', at(11)).readyAt(DAY)).toEqual(at(12));
    expect(almost.skipItem('c', at(15)).readyAt(DAY)).toEqual(at(15));
    expect(almost.toggleItem('c', at(11)).toggleItem('a', at(13)).readyAt(DAY)).toBeNull();
  });

  it('対象日に使わない持ち物のチェックは数えない', () => {
    const other = ((DAY.dayOfWeek() + 1) % 7) as 0;
    const c = withItems()
      .addItem({ id: 'z', name: '体操服', weekdays: [other] }, at(5))
      .toggleItem('a', at(10))
      .toggleItem('b', at(11))
      .toggleItem('c', at(12))
      .toggleItem('z', at(20));
    expect(c.readyAt(DAY)).toEqual(at(12));
  });
});

describe('前回の準備のまま（5.16・Q27）', () => {
  // 区切り（対象日が対象日になる時刻）を at(20) とする
  const roundStart = at(20);

  it('チェックもスキップもなければ lastActionAt は null で、前回の準備ではない', () => {
    const c = withItems();
    expect(c.lastActionAt()).toBeNull();
    expect(c.isFromEarlierRound(roundStart)).toBe(false);
  });

  it('いちばん新しいチェックが区切りより前なら前回の準備（準備OKでも）。ちょうど・後なら今回', () => {
    const before = withItems().toggleItem('a', at(10)).toggleItem('b', at(19)).toggleItem('c', at(15));
    expect(before.lastActionAt()).toEqual(at(19));
    expect(before.isReady(DAY)).toBe(true);
    expect(before.isFromEarlierRound(roundStart)).toBe(true);

    expect(withItems().toggleItem('a', at(10)).toggleItem('b', at(20)).isFromEarlierRound(roundStart)).toBe(false);
    expect(withItems().toggleItem('a', at(10)).toggleItem('b', at(21)).isFromEarlierRound(roundStart)).toBe(false);
  });

  it('スキップの方が新しければスキップの時刻で決める（今回スキップしたら今回の準備）', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).skipItem('c', at(25));
    expect(c.lastActionAt()).toEqual(at(25));
    expect(c.isFromEarlierRound(roundStart)).toBe(false);
  });

  it('外したチェック・やめたスキップは数えない', () => {
    const c = withItems()
      .toggleItem('a', at(10))
      .toggleItem('b', at(25))
      .toggleItem('b', at(26))
      .skipItem('c', at(27))
      .unskipItem('c', at(28));
    expect(c.lastActionAt()).toEqual(at(10));
    expect(c.isFromEarlierRound(roundStart)).toBe(true);
  });

  it('リセットより前の古いチェックは数えない（リセットしたら前回の準備ではない）', () => {
    const c = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).reset(at(12));
    expect(c.lastActionAt()).toBeNull();
    expect(c.isFromEarlierRound(roundStart)).toBe(false);
  });

  it('前回のチェックの1つを外してまたチェックすると、いちばん新しい操作が今になり今回の準備になる（残りは前回のまま）', () => {
    const before = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).toggleItem('c', at(12));
    const retapped = before.toggleItem('a', at(30)).toggleItem('a', at(31));
    expect(retapped.isReady(DAY)).toBe(true);
    expect(retapped.isFromEarlierRound(roundStart)).toBe(false);
    expect(retapped.checkOf('b')?.at).toEqual(at(11));
  });

  it('isReadyThisRound は準備OKで前回の準備のままでないときだけ true', () => {
    const earlier = withItems().toggleItem('a', at(10)).toggleItem('b', at(11)).toggleItem('c', at(12));
    expect(earlier.isReady(DAY)).toBe(true);
    expect(earlier.isReadyThisRound(DAY, roundStart)).toBe(false);
    // 今回スキップして準備OKのまま今回の準備になる
    expect(earlier.skipItem('c', at(30)).isReadyThisRound(DAY, roundStart)).toBe(true);
    // 今回の準備でも、全部そろっていなければ false
    expect(withItems().toggleItem('a', at(30)).isReadyThisRound(DAY, roundStart)).toBe(false);
  });

  it('区切りが不正な日時なら ValidationError', () => {
    expect(() => withItems().toggleItem('a', at(10)).isFromEarlierRound(new Date(Number.NaN))).toThrow(ValidationError);
  });
});
