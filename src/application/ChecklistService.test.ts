import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChecklistChangeEvent } from '../domain/checklist/ChecklistRepository';
import { ChecklistNotFoundError, ItemNotFoundError, ValidationError } from '../domain/checklist/errors';
import { InMemoryChecklistRepository } from '../infrastructure/repository/InMemoryChecklistRepository';
import { FixedClock, SequentialIdGenerator } from '../testing/fakes';
import { ChecklistService } from './ChecklistService';

const T0 = new Date('2026-11-28T07:00:00.000Z');

describe('ChecklistService', () => {
  let repo: InMemoryChecklistRepository;
  let clock: FixedClock;
  let service: ChecklistService;

  beforeEach(() => {
    repo = new InMemoryChecklistRepository();
    clock = new FixedClock(T0);
    service = new ChecklistService(repo, clock, new SequentialIdGenerator());
  });

  it('リストを作成して保存する（ID と時刻は注入したものを使う）', async () => {
    const created = await service.createChecklist(' 保育園 ');
    expect(created.id).toBe('id-1');
    expect(created.name).toBe('保育園');
    expect(created.createdAt).toEqual(T0);
    expect(await service.get('id-1')).toBe(created);
    expect(await service.listAll()).toEqual([created]);
  });

  it('不正な名前では作成せず ValidationError', async () => {
    await expect(service.createChecklist('  ')).rejects.toBeInstanceOf(ValidationError);
    expect(await service.listAll()).toEqual([]);
  });

  it('listAll は作成日時の昇順', async () => {
    await service.createChecklist('保育園');
    clock.advanceMinutes(1);
    await service.createChecklist('旅行');
    expect((await service.listAll()).map((c) => c.name)).toEqual(['保育園', '旅行']);
  });

  it('一連の操作: 追加 → チェック → 準備OK → リセット', async () => {
    const { id } = await service.createChecklist('保育園');
    clock.advanceMinutes(1);
    let c = await service.addItem(id, '着替え', 3);
    const kigae = c.items[0]!.id;
    c = await service.addItem(id, '連絡帳', 1);
    const renraku = c.items[1]!.id;
    expect(c.items.map((i) => i.label)).toEqual(['着替え ×3', '連絡帳']);

    clock.advanceMinutes(60);
    c = await service.toggleItem(id, kigae);
    expect(c.isItemChecked(kigae)).toBe(true);
    expect(c.isReady()).toBe(false);

    clock.advanceMinutes(1);
    c = await service.toggleItem(id, renraku);
    expect(c.isReady()).toBe(true);
    expect(c.lastCheckedAt()).toEqual(clock.now());

    clock.advanceMinutes(1);
    c = await service.reset(id);
    expect(c.checkedCount()).toBe(0);
    expect(c.lastResetAt).toEqual(clock.now());

    // 保存されている
    const stored = await service.get(id);
    expect(stored?.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('rename / updateItem / moveItem / removeItem', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, 'a', 1);
    await service.addItem(id, 'b', 1);
    const c0 = await service.addItem(id, 'c', 1);
    const [a, , cId] = c0.items.map((i) => i.id);

    expect((await service.renameChecklist(id, '旅行')).name).toBe('旅行');
    expect((await service.updateItem(id, a!, { quantity: 5 })).getItem(a!).quantity).toBe(5);
    expect((await service.moveItem(id, cId!, 0)).items.map((i) => i.name)).toEqual(['c', 'a', 'b']);
    expect((await service.removeItem(id, a!)).items.map((i) => i.name)).toEqual(['c', 'b']);
    expect((await service.get(id))?.items.map((i) => i.name)).toEqual(['c', 'b']);
  });

  it('deleteChecklist（存在しなくてもエラーにしない）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.deleteChecklist(id);
    expect(await service.get(id)).toBeNull();
    await expect(service.deleteChecklist('nope')).resolves.toBeUndefined();
  });

  it('存在しないリストは ChecklistNotFoundError', async () => {
    await expect(service.toggleItem('nope', 'x')).rejects.toBeInstanceOf(ChecklistNotFoundError);
    await expect(service.renameChecklist('nope', 'x')).rejects.toBeInstanceOf(ChecklistNotFoundError);
    await expect(service.reset('nope')).rejects.toBeInstanceOf(ChecklistNotFoundError);
  });

  it('ドメインのエラーはそのまま投げ、保存しない', async () => {
    const { id } = await service.createChecklist('保育園');
    const saveSpy = vi.spyOn(repo, 'save');
    await expect(service.toggleItem(id, 'nope')).rejects.toBeInstanceOf(ItemNotFoundError);
    await expect(service.addItem(id, '帽子', 0)).rejects.toBeInstanceOf(ValidationError);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('変更がなければ保存しない', async () => {
    const { id } = await service.createChecklist('保育園');
    const saveSpy = vi.spyOn(repo, 'save');
    await service.renameChecklist(id, '保育園');
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('subscribe でリポジトリの変更通知を受け取り、解除できる', async () => {
    const events: ChecklistChangeEvent[] = [];
    const unsubscribe = service.subscribe((e) => events.push(e));
    const { id } = await service.createChecklist('保育園');
    await service.deleteChecklist(id);
    unsubscribe();
    await service.createChecklist('旅行');
    expect(events).toEqual([
      { type: 'saved', id },
      { type: 'deleted', id },
    ]);
  });

  it('引数なしのリスナーも渡せる', async () => {
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    await service.createChecklist('保育園');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('同時に呼んでも互いの変更を上書きしない', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, 'a', 1);
    const c = await service.addItem(id, 'b', 1);
    const [a, b] = c.items.map((i) => i.id);
    clock.advanceMinutes(1);
    await Promise.all([service.toggleItem(id, a!), service.toggleItem(id, b!)]);
    expect((await service.get(id))?.isReady()).toBe(true);
  });

  it('takeSkippedDataReport はリポジトリの報告を中継する', async () => {
    expect(await service.takeSkippedDataReport()).toBeNull();
    vi.spyOn(repo, 'takeSkippedDataReport').mockResolvedValueOnce({ backedUp: true });
    expect(await service.takeSkippedDataReport()).toEqual({ backedUp: true });
  });

  it('失敗した操作の後も次の操作は実行される', async () => {
    const { id } = await service.createChecklist('保育園');
    const failing = service.toggleItem(id, 'nope');
    const next = service.addItem(id, '帽子', 1);
    await expect(failing).rejects.toBeInstanceOf(ItemNotFoundError);
    expect((await next).items).toHaveLength(1);
  });
});
