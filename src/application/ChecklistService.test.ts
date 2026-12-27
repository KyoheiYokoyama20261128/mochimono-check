import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChecklistChangeEvent } from '../domain/checklist/ChecklistRepository';
import { ChecklistNotFoundError, ItemNotFoundError, ResetUndoUnavailableError, ValidationError } from '../domain/checklist/errors';
import { InMemoryChecklistRepository } from '../infrastructure/repository/InMemoryChecklistRepository';
import { FixedClock, SequentialIdGenerator } from '../testing/fakes';
import { ChecklistService } from './ChecklistService';
import { FixedCurrentMemberProvider, NO_CURRENT_MEMBER, type CurrentMemberProvider } from './CurrentMemberProvider';
import { SerialExecutor } from './SerialExecutor';
import { LocalDate } from '../domain/shared/LocalDate';

/** 数える日（曜日付きの持ち物が無いリストでは、どの日でも結果は同じ。design.md 5.9） */
const DAY = LocalDate.of(2026, 11, 28);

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

  it('listAll は一覧の並び（新しいリストは末尾。5.11）', async () => {
    await service.createChecklist('保育園');
    clock.advanceMinutes(1);
    await service.createChecklist('旅行');
    expect((await service.listAll()).map((c) => [c.name, c.sortOrder])).toEqual([
      ['保育園', 1000],
      ['旅行', 2000],
    ]);
  });

  it('今回だけスキップ → 残りをチェックで準備OK → リセットでスキップも外れる（5.13）', async () => {
    const { id } = await service.createChecklist('保育園');
    let c = await service.addItem(id, 'シーツ', 1);
    const sheet = c.items[0]!.id;
    c = await service.addItem(id, '連絡帳', 1);
    const renraku = c.items[1]!.id;
    clock.advanceMinutes(1);
    c = await service.skipItem(id, sheet);
    expect(c.isItemSkipped(sheet)).toBe(true);
    c = await service.toggleItem(id, renraku);
    expect(c.isReady(DAY)).toBe(true);
    expect((await repo.findById(id))?.isItemSkipped(sheet)).toBe(true);
    c = await service.unskipItem(id, sheet);
    expect(c.isReady(DAY)).toBe(false);
    await service.skipItem(id, sheet);
    clock.advanceMinutes(1);
    c = (await service.reset(id, DAY)).checklist;
    expect(c.isItemSkipped(sheet)).toBe(false);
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
    expect(c.isReady(DAY)).toBe(false);

    clock.advanceMinutes(1);
    c = await service.toggleItem(id, renraku);
    expect(c.isReady(DAY)).toBe(true);
    expect(c.lastCheckedAt()).toEqual(clock.now());

    clock.advanceMinutes(1);
    c = (await service.reset(id, DAY)).checklist;
    expect(c.checkedCount(DAY)).toBe(0);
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

  it('addItem / updateItem でアイコンを保存する（5.7）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, 'Tシャツ', 2, 'tshirt');
    const c = await service.addItem(id, '連絡帳', 1);
    const [shirt, book] = c.items.map((i) => i.id);
    expect(c.items.map((i) => i.icon)).toEqual(['tshirt', null]);

    await service.updateItem(id, book!, { icon: 'contact-book' });
    await service.updateItem(id, shirt!, { icon: null });
    const stored = await service.get(id);
    expect(stored?.items.map((i) => i.icon)).toEqual([null, 'contact-book']);

    const saveSpy = vi.spyOn(repo, 'save');
    await expect(service.updateItem(id, book!, { icon: 'Bad Icon' })).rejects.toBeInstanceOf(ValidationError);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('saveWeekdayTable は時間割の変更を1回で保存し、不正・変更なしなら保存しない（5.18）', async () => {
    const { id } = await service.createChecklist('小学校');
    await service.addItem(id, '国語', 1, null, [1]);
    const c = await service.addItem(id, '音楽', 1, null, [2]);
    const [ja, music] = c.items.map((i) => i.id);
    const save = vi.spyOn(repo, 'save');
    const after = await service.saveWeekdayTable(id, {
      updates: [{ itemId: ja!, workweek: [1, 3] }],
      additions: [
        { name: '算数', icon: 'arithmetic', weekdays: [2] },
        { name: '理科', icon: 'science', weekdays: [4] },
      ],
      removals: [music!],
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(after.items.map((i) => [i.name, i.weekdays])).toEqual([
      ['国語', [1, 3]],
      ['算数', [2]],
      ['理科', [4]],
    ]);
    expect(await service.get(id)).toBe(after);

    await service.saveWeekdayTable(id, { updates: [], additions: [], removals: [] });
    await expect(
      service.saveWeekdayTable(id, { updates: [{ itemId: ja!, workweek: [] }], additions: [], removals: [] }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('addItem / updateItem で曜日を保存する（5.9）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, 'シーツ', 1, null, [4, 1]);
    const c = await service.addItem(id, '連絡帳', 1);
    const [sheets, book] = c.items.map((i) => i.id);
    expect(c.items.map((i) => i.weekdays)).toEqual([[1, 4], null]);

    await service.updateItem(id, book!, { weekdays: [5] });
    await service.updateItem(id, sheets!, { weekdays: null });
    const stored = await service.get(id);
    expect(stored?.items.map((i) => i.weekdays)).toEqual([null, [5]]);

    const saveSpy = vi.spyOn(repo, 'save');
    await expect(service.updateItem(id, book!, { weekdays: [7] })).rejects.toBeInstanceOf(ValidationError);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  describe('addItems（design.md 5.10「AI の候補から追加」）', () => {
    const d10 = LocalDate.of(2026, 12, 10);
    const draft = (name: string, quantity = 1) => ({ name, quantity, icon: null, weekdays: null, onlyOn: d10 });

    it('並びの順に末尾へ足し、1回で保存する', async () => {
      const { id } = await service.createChecklist('保育園');
      await service.addItem(id, '連絡帳', 1);
      const saveSpy = vi.spyOn(repo, 'save');
      const c = await service.addItems(id, [draft('お弁当'), { ...draft('着替え', 2), icon: 'tshirt' }]);
      expect(c.items.map((i) => [i.name, i.quantity, i.icon, i.onlyOn])).toEqual([
        ['連絡帳', 1, null, null],
        ['お弁当', 1, null, d10],
        ['着替え', 2, 'tshirt', d10],
      ]);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(await service.get(id)).toBe(c);
    });

    it('1件でも不正なら ValidationError で何も足さない', async () => {
      const { id } = await service.createChecklist('保育園');
      const saveSpy = vi.spyOn(repo, 'save');
      await expect(service.addItems(id, [draft('お弁当'), draft(' ')])).rejects.toBeInstanceOf(ValidationError);
      await expect(service.addItems(id, [draft('お弁当', 0)])).rejects.toBeInstanceOf(ValidationError);
      expect(saveSpy).not.toHaveBeenCalled();
      expect((await service.get(id))?.items).toEqual([]);
    });

    it('0件なら保存しない。リストが無ければ ChecklistNotFoundError', async () => {
      const { id } = await service.createChecklist('保育園');
      const saveSpy = vi.spyOn(repo, 'save');
      expect((await service.addItems(id, [])).items).toEqual([]);
      expect(saveSpy).not.toHaveBeenCalled();
      await expect(service.addItems('none', [draft('お弁当')])).rejects.toBeInstanceOf(ChecklistNotFoundError);
    });
  });

  it('addItem / updateItem で今回だけの日付を保存する（5.10）', async () => {
    const { id } = await service.createChecklist('保育園');
    const d10 = LocalDate.of(2026, 12, 10);
    const c = await service.addItem(id, 'お弁当', 1, null, null, d10);
    const [bento] = c.items.map((i) => i.id);
    expect(c.getItem(bento!).onlyOn).toBe(d10);

    await service.updateItem(id, bento!, { weekdays: null, onlyOn: LocalDate.of(2026, 12, 11) });
    expect((await service.get(id))?.getItem(bento!).onlyOn?.toString()).toBe('2026-12-11');

    const saveSpy = vi.spyOn(repo, 'save');
    await expect(service.updateItem(id, bento!, { weekdays: [1] })).rejects.toBeInstanceOf(ValidationError);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('reset(id, day) で、日付が day より前の今回だけの持ち物を削除する（5.10）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, '着替え', 3);
    await service.addItem(id, 'お弁当', 1, null, null, LocalDate.of(2026, 11, 27));
    await service.addItem(id, '絵の具', 1, null, null, DAY);
    const { checklist: c } = await service.reset(id, DAY);
    expect(c.items.map((i) => i.name)).toEqual(['着替え', '絵の具']);
    expect((await service.get(id))?.items.map((i) => i.name)).toEqual(['着替え', '絵の具']);
  });

  it('undoReset でリセット前のチェックと削除した今回だけの持ち物に戻り、保存される（5.12）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, '着替え', 3);
    const added = await service.addItem(id, 'お弁当', 1, null, null, LocalDate.of(2026, 11, 27));
    clock.advanceMinutes(1);
    await service.toggleItem(id, added.items[0]!.id);
    clock.advanceMinutes(1);
    const { undo } = await service.reset(id, DAY);
    clock.advanceMinutes(1);
    const c = await service.undoReset(undo);
    expect(c.items.map((i) => i.name)).toEqual(['着替え', 'お弁当']);
    expect(c.isItemChecked(added.items[0]!.id)).toBe(true);
    expect(c.lastResetAt).toBeNull();
    expect((await service.get(id))?.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('その後にリセットされていたら undoReset は ResetUndoUnavailableError で、保存しない（5.12）', async () => {
    const { id } = await service.createChecklist('保育園');
    await service.addItem(id, '着替え', 3);
    const { undo } = await service.reset(id, DAY);
    clock.advanceMinutes(1);
    const { checklist: again } = await service.reset(id, DAY);
    await expect(service.undoReset(undo)).rejects.toBeInstanceOf(ResetUndoUnavailableError);
    expect((await service.get(id))?.toSnapshot()).toEqual(again.toSnapshot());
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
    await expect(service.reset('nope', DAY)).rejects.toBeInstanceOf(ChecklistNotFoundError);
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
    expect((await service.get(id))?.isReady(DAY)).toBe(true);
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

describe('ChecklistService.duplicateChecklist（5.5）', () => {
  async function setup() {
    const repo = new InMemoryChecklistRepository();
    const clock = new FixedClock(T0);
    const service = new ChecklistService(
      repo,
      clock,
      new SequentialIdGenerator(),
      new SerialExecutor(),
      new FixedCurrentMemberProvider('m-papa'),
    );
    const { id } = await service.createChecklist('旅行'); // id-1
    await service.addItem(id, '着替え', 3); // id-2
    await service.addItem(id, '水着', 1); // id-3
    const c = await service.addItem(id, 'タオル', 2); // id-4
    clock.advanceMinutes(10);
    await service.toggleItem(id, c.items[0]!.id);
    await service.reset(id, DAY);
    clock.advanceMinutes(1);
    await service.toggleItem(id, c.items[2]!.id);
    clock.advanceMinutes(60);
    return { repo, clock, service, id };
  }

  it('注入した ID・時刻で新しいリストを保存し、チェックはすべて外れている', async () => {
    const { clock, service, id } = await setup();
    const copy = await service.duplicateChecklist(id, ' 旅行のコピー ');
    expect(copy.id).toBe('id-5');
    expect(copy.items.map((i) => i.id)).toEqual(['id-6', 'id-7', 'id-8']);
    expect(copy.name).toBe('旅行のコピー');
    expect(copy.items.map((i) => i.label)).toEqual(['着替え ×3', '水着', 'タオル ×2']);
    expect(copy.checkedCount(DAY)).toBe(0);
    expect(copy.lastReset()).toBeNull();
    expect(copy.createdAt).toEqual(clock.now());
    expect((await service.get('id-5'))?.toSnapshot()).toEqual(copy.toSnapshot());
    expect((await service.listAll()).map((c) => c.name)).toEqual(['旅行', '旅行のコピー']);
  });

  it('元のリストは変わらない（保存もしない）', async () => {
    const { repo, service, id } = await setup();
    const before = (await service.get(id))!.toSnapshot();
    const save = vi.spyOn(repo, 'save');
    await service.duplicateChecklist(id, '旅行2');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0].id).not.toBe(id);
    expect((await service.get(id))!.toSnapshot()).toEqual(before);
  });

  it('同じリストを2回複製すると別々のリストになる', async () => {
    const { service, id } = await setup();
    const a = await service.duplicateChecklist(id, '旅行のコピー');
    const b = await service.duplicateChecklist(id, '旅行のコピー');
    expect(a.id).not.toBe(b.id);
    expect(await service.listAll()).toHaveLength(3);
  });

  it('元のリストが無ければ ChecklistNotFoundError、名前が不正なら ValidationError。どちらも保存しない', async () => {
    const { service, id } = await setup();
    await expect(service.duplicateChecklist('none', 'x')).rejects.toBeInstanceOf(ChecklistNotFoundError);
    await expect(service.duplicateChecklist(id, '  ')).rejects.toBeInstanceOf(ValidationError);
    await expect(service.duplicateChecklist(id, 'a'.repeat(31))).rejects.toBeInstanceOf(ValidationError);
    expect(await service.listAll()).toHaveLength(1);
  });

  it('他の変更操作と順番に実行される（直前の追加の後の内容を複製する）', async () => {
    const { service, id } = await setup();
    const source = (await service.get(id))!;
    const [added, copy] = await Promise.all([
      service.addItem(id, '帽子', 1),
      service.duplicateChecklist(id, 'コピー'),
    ]);
    expect(added.items).toHaveLength(source.items.length + 1);
    expect(copy.items.map((i) => i.name)).toEqual([...source.items.map((i) => i.name), '帽子']);
  });

  it('保存すると変更が通知される', async () => {
    const { service, id } = await setup();
    const events: ChecklistChangeEvent[] = [];
    service.subscribe((e) => events.push(e));
    const copy = await service.duplicateChecklist(id, 'コピー');
    expect(events).toEqual([{ type: 'saved', id: copy.id }]);
  });
});

describe('ChecklistService: 誰がチェック／リセットしたか（9.8）', () => {
  async function setup(members?: CurrentMemberProvider) {
    const repo = new InMemoryChecklistRepository();
    const clock = new FixedClock(T0);
    const service =
      members === undefined
        ? new ChecklistService(repo, clock, new SequentialIdGenerator())
        : new ChecklistService(repo, clock, new SequentialIdGenerator(), new SerialExecutor(), members);
    const { id } = await service.createChecklist('保育園');
    const c = await service.addItem(id, '着替え', 3);
    clock.advanceMinutes(1);
    return { repo, clock, service, id, itemId: c.items[0]!.id };
  }

  it('固定のメンバーで checkedBy / lastResetBy が入り、保存される', async () => {
    const { repo, clock, service, id, itemId } = await setup(new FixedCurrentMemberProvider('m-papa'));
    let c = await service.toggleItem(id, itemId);
    expect(c.checkOf(itemId)).toEqual({ at: clock.now(), by: 'm-papa' });
    clock.advanceMinutes(1);
    c = (await service.reset(id, DAY)).checklist;
    expect(c.lastReset()).toEqual({ at: clock.now(), by: 'm-papa' });
    const stored = await repo.findById(id);
    expect(stored?.lastResetBy).toBe('m-papa');
    expect(stored?.getItem(itemId).checkedBy).toBe('m-papa');
  });

  it('既定（NO_CURRENT_MEMBER）では null（第1段階と同じ）', async () => {
    const { service, id, itemId } = await setup();
    const c = await service.reset(id, DAY).then(() => service.toggleItem(id, itemId));
    expect(c.getItem(itemId).checkedBy).toBeNull();
    expect(c.lastResetBy).toBeNull();
    expect(NO_CURRENT_MEMBER.currentMemberId()).toBeNull();
  });

  it('操作のたびに今の操作者を問い合わせる', async () => {
    let current: string | null = 'm-papa';
    const { service, id, itemId } = await setup({ currentMemberId: () => current });
    await service.toggleItem(id, itemId);
    await service.toggleItem(id, itemId);
    current = 'm-mama';
    const c = await service.toggleItem(id, itemId);
    expect(c.getItem(itemId).checkedBy).toBe('m-mama');
  });

  it('外すと checkedBy は null に戻る', async () => {
    const { service, id, itemId } = await setup(new FixedCurrentMemberProvider('m-papa'));
    await service.toggleItem(id, itemId);
    const c = await service.toggleItem(id, itemId);
    expect(c.isItemChecked(itemId)).toBe(false);
    expect(c.getItem(itemId).checkedBy).toBeNull();
  });
});

describe('ChecklistService: リストの並べ替え（5.11）', () => {
  async function setup() {
    const repo = new InMemoryChecklistRepository();
    const clock = new FixedClock(T0);
    const service = new ChecklistService(repo, clock, new SequentialIdGenerator());
    for (const name of ['保育園', '旅行', 'スイミング']) {
      await service.createChecklist(name);
      clock.advanceMinutes(1);
    }
    return { repo, clock, service };
  }
  const names = async (service: ChecklistService) => (await service.listAll()).map((c) => c.name);

  it('moveChecklist で並びが変わり、変わったリストだけ保存する', async () => {
    const { repo, service } = await setup();
    const saved: string[] = [];
    repo.subscribe((e) => {
      if (e.type === 'saved') saved.push(e.id);
    });
    const swimming = (await service.listAll())[2]!;
    await service.moveChecklist(swimming.id, 0);
    expect(await names(service)).toEqual(['スイミング', '保育園', '旅行']);
    expect(saved).toEqual([swimming.id]);
    expect((await service.get(swimming.id))!.sortOrder).toBe(0);
    expect((await service.get(swimming.id))!.updatedAt).toEqual(new Date(T0.getTime() + 3 * 60_000));
  });

  it('同じ位置なら何も保存しない。見つからない ID は ChecklistNotFoundError', async () => {
    const { repo, service } = await setup();
    const save = vi.spyOn(repo, 'save');
    const first = (await service.listAll())[0]!;
    await service.moveChecklist(first.id, 0);
    expect(save).not.toHaveBeenCalled();
    await expect(service.moveChecklist('none', 0)).rejects.toBeInstanceOf(ChecklistNotFoundError);
  });

  it('並べ替えたあとに作成・複製したリストは末尾に入る', async () => {
    const { service } = await setup();
    const [nursery, trip] = await service.listAll();
    await service.moveChecklist(trip!.id, 99); // 保育園, スイミング, 旅行（旅行 = 4000）
    await service.createChecklist('お泊まり');
    await service.duplicateChecklist(nursery!.id, '保育園のコピー');
    expect(await names(service)).toEqual(['保育園', 'スイミング', '旅行', 'お泊まり', '保育園のコピー']);
    expect((await service.listAll()).map((c) => c.sortOrder)).toEqual([1000, 3000, 4000, 5000, 6000]);
  });
});
