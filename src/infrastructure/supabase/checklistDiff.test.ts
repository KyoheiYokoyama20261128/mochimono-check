import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import { diffChecklist } from './checklistDiff';

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);

function base(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: at(0) })
    .addItem({ id: 'i1', name: '着替え', quantity: 3 }, at(1))
    .addItem({ id: 'i2', name: '連絡帳', quantity: 1 }, at(2))
    .addItem({ id: 'i3', name: 'タオル', quantity: 2 }, at(3));
}

describe('diffChecklist', () => {
  it('base が null なら新規（upsert・全持ち物）', () => {
    const p = diffChecklist(null, base(), 'h1');
    expect(p?.mode).toBe('upsert');
    expect(p?.checklist).toMatchObject({ id: 'c1', household_id: 'h1', name: '保育園' });
    expect(p?.upsertItems.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
    expect(p?.deleteItemIds).toEqual([]);
  });

  it('チェック1件だけなら items_only・1行', () => {
    const b = base();
    const p = diffChecklist(b, b.toggleItem('i2', at(10), 'm1'), 'h1');
    expect(p?.mode).toBe('items_only');
    expect(p?.upsertItems).toHaveLength(1);
    expect(p?.upsertItems[0]).toMatchObject({ id: 'i2', checked_at: at(10).toISOString(), checked_by: 'm1' });
    expect(p?.deleteItemIds).toEqual([]);
  });

  it('アイコンの変更は items_only・その1行（5.7）', () => {
    const b = base();
    const p = diffChecklist(b, b.updateItem('i3', { icon: 'loop-towel' }, at(10)), 'h1');
    expect(p?.mode).toBe('items_only');
    expect(p?.upsertItems).toHaveLength(1);
    expect(p?.upsertItems[0]).toMatchObject({ id: 'i3', icon: 'loop-towel' });
  });

  it('updatedAt が同じでも icon が違えば送る', () => {
    const b = base();
    const snap = b.toSnapshot();
    const next = Checklist.restore({ ...snap, items: snap.items.map((i) => (i.id === 'i1' ? { ...i, icon: 'tshirt' } : i)) });
    expect(diffChecklist(b, next, 'h1')?.upsertItems.map((i) => i.id)).toEqual(['i1']);
  });

  it('曜日の変更は items_only・その1行（5.9）', () => {
    const b = base();
    const p = diffChecklist(b, b.updateItem('i2', { weekdays: [1, 4] }, at(10)), 'h1');
    expect(p?.mode).toBe('items_only');
    expect(p?.upsertItems).toHaveLength(1);
    expect(p?.upsertItems[0]).toMatchObject({ id: 'i2', weekdays: [1, 4] });
  });

  it('updatedAt が同じでも weekdays が違えば送る。同じ曜日なら送らない', () => {
    const b = base().updateItem('i1', { weekdays: [1] }, at(5));
    const snap = b.toSnapshot();
    const changed = Checklist.restore({
      ...snap,
      items: snap.items.map((i) => (i.id === 'i1' ? { ...i, weekdays: [1, 2] } : i)),
    });
    expect(diffChecklist(b, changed, 'h1')?.upsertItems.map((i) => i.id)).toEqual(['i1']);
    const same = Checklist.restore({ ...snap, items: snap.items.map((i) => ({ ...i })) });
    expect(diffChecklist(b, same, 'h1')).toBeNull();
    const toEveryDay = Checklist.restore({
      ...snap,
      items: snap.items.map((i) => (i.id === 'i1' ? { ...i, weekdays: null } : i)),
    });
    expect(diffChecklist(b, toEveryDay, 'h1')?.upsertItems.map((i) => i.id)).toEqual(['i1']);
  });

  it('今回だけの日付の変更は items_only・その1行（5.10）', () => {
    const b = base();
    const p = diffChecklist(b, b.updateItem('i2', { onlyOn: LocalDate.of(2026, 12, 10) }, at(10)), 'h1');
    expect(p?.mode).toBe('items_only');
    expect(p?.upsertItems).toHaveLength(1);
    expect(p?.upsertItems[0]).toMatchObject({ id: 'i2', only_on: '2026-12-10', weekdays: null });
  });

  it('updatedAt が同じでも only_on が違えば送る', () => {
    const b = base().updateItem('i1', { onlyOn: LocalDate.of(2026, 12, 10) }, at(5));
    const snap = b.toSnapshot();
    const changed = Checklist.restore({
      ...snap,
      items: snap.items.map((i) => (i.id === 'i1' ? { ...i, onlyOn: LocalDate.of(2026, 12, 11) } : i)),
    });
    expect(diffChecklist(b, changed, 'h1')?.upsertItems.map((i) => i.id)).toEqual(['i1']);
    const same = Checklist.restore({ ...snap, items: snap.items.map((i) => ({ ...i, onlyOn: i.onlyOn })) });
    expect(diffChecklist(b, same, 'h1')).toBeNull();
  });

  it('終わった持ち物を消すリセットは update・消した持ち物は deleteItemIds（5.10）', () => {
    const b = base().updateItem('i2', { onlyOn: LocalDate.of(2026, 12, 10) }, at(5));
    const p = diffChecklist(b, b.reset(at(10), 'm1', LocalDate.of(2026, 12, 11)), 'h1');
    expect(p?.mode).toBe('update');
    expect(p?.upsertItems).toEqual([]);
    expect(p?.deleteItemIds).toEqual(['i2']);
  });

  it('名前変更なら update・持ち物0行', () => {
    const b = base();
    const p = diffChecklist(b, b.rename('旅行', at(10)), 'h1');
    expect(p?.mode).toBe('update');
    expect(p?.checklist.name).toBe('旅行');
    expect(p?.upsertItems).toEqual([]);
  });

  it('リセットは update（持ち物は書き換えない）', () => {
    const b = base().toggleItem('i1', at(5), 'm1');
    const p = diffChecklist(b, b.reset(at(10), 'm2'), 'h1');
    expect(p).toMatchObject({ mode: 'update', upsertItems: [], deleteItemIds: [] });
    expect(p?.checklist).toMatchObject({ last_reset_at: at(10).toISOString(), last_reset_by: 'm2' });
  });

  it('持ち物の削除は update＋削除1件', () => {
    const b = base();
    const p = diffChecklist(b, b.removeItem('i2', at(10)), 'h1');
    expect(p?.mode).toBe('update');
    expect(p?.upsertItems).toEqual([]);
    expect(p?.deleteItemIds).toEqual(['i2']);
  });

  it('持ち物の追加は追加した行だけ', () => {
    const b = base();
    const p = diffChecklist(b, b.addItem({ id: 'i4', name: '水筒' }, at(10)), 'h1');
    expect(p?.mode).toBe('update');
    expect(p?.upsertItems.map((i) => i.id)).toEqual(['i4']);
  });

  it('並べ替えは sortOrder が変わった行だけ', () => {
    const b = base();
    const next = b.moveItem('i3', 0, at(10));
    const p = diffChecklist(b, next, 'h1');
    const changed = next.items.filter((i) => i.sortOrder !== b.items.find((x) => x.id === i.id)?.sortOrder);
    expect(p?.upsertItems.map((i) => i.id).sort()).toEqual(changed.map((i) => i.id).sort());
    expect(p?.upsertItems.length).toBeLessThan(3);
  });

  it('リストの並び順の変更は update・持ち物0行（5.11）', () => {
    const b = base();
    const p = diffChecklist(b, b.withSortOrder(500, at(10)), 'h1');
    expect(p?.mode).toBe('update');
    expect(p?.checklist).toMatchObject({ id: 'c1', sort_order: 500, updated_at: at(10).toISOString() });
    expect(p?.upsertItems).toEqual([]);
    expect(p?.deleteItemIds).toEqual([]);
  });

  it('updatedAt が同じでも sort_order が違えば送る', () => {
    const b = base();
    const next = Checklist.restore({ ...b.toSnapshot(), sortOrder: 1500 });
    expect(diffChecklist(b, next, 'h1')?.mode).toBe('update');
  });

  it('変更がなければ null', () => {
    const b = base();
    expect(diffChecklist(b, Checklist.restore(b.toSnapshot()), 'h1')).toBeNull();
  });
});
