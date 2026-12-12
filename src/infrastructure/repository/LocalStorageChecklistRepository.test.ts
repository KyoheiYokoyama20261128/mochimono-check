import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { NewerDataVersionError, type ChecklistChangeEvent } from '../../domain/checklist/ChecklistRepository';
import { FixedClock } from '../../testing/fakes';
import {
  CORRUPTED_KEY_PREFIX,
  LocalStorageChecklistRepository,
  STORAGE_KEY,
  type StorageEventLike,
  type StorageLike,
} from './LocalStorageChecklistRepository';

class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
  keys(): string[] {
    return [...this.data.keys()];
  }
}

class FakeWindow {
  readonly listeners = new Set<(e: StorageEventLike) => void>();
  addEventListener(_type: 'storage', l: (e: StorageEventLike) => void): void {
    this.listeners.add(l);
  }
  removeEventListener(_type: 'storage', l: (e: StorageEventLike) => void): void {
    this.listeners.delete(l);
  }
  dispatch(e: StorageEventLike): void {
    for (const l of this.listeners) l(e);
  }
}

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);

function list(id: string, name: string, createdMinute: number): Checklist {
  return Checklist.create({ id, name, now: at(createdMinute) })
    .addItem({ id: `${id}-i1`, name: '着替え', quantity: 3 }, at(createdMinute + 1))
    .toggleItem(`${id}-i1`, at(createdMinute + 2));
}

describe('LocalStorageChecklistRepository', () => {
  let storage: FakeStorage;
  let win: FakeWindow;
  let logger: { warn: ReturnType<typeof vi.fn<(...args: unknown[]) => void>> };
  let repo: LocalStorageChecklistRepository;
  const clock = new FixedClock(new Date('2026-11-28T12:00:00.000Z'));

  beforeEach(() => {
    storage = new FakeStorage();
    win = new FakeWindow();
    logger = { warn: vi.fn<(...args: unknown[]) => void>() };
    repo = new LocalStorageChecklistRepository(storage, { eventSource: win, clock, logger });
  });

  const newRepo = () => new LocalStorageChecklistRepository(storage, { clock, logger });

  it('空のときは []', async () => {
    expect(await repo.findAll()).toEqual([]);
    expect(await repo.findById('x')).toBeNull();
  });

  it('保存 → 別インスタンスで読み込みで同じ内容（往復変換）', async () => {
    const c = list('c1', '保育園', 0).reset(at(10));
    await repo.save(c);
    const loaded = await newRepo().findById('c1');
    expect(loaded?.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('キー mochimono-check:v1 に schemaVersion 7 の JSON で保存する（キー名の v1 は保存場所の世代、9.7）', async () => {
    await repo.save(list('c1', '保育園', 0));
    expect(STORAGE_KEY).toBe('mochimono-check:v1');
    expect(storage.keys()).toEqual([STORAGE_KEY]);
    const root = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(root.schemaVersion).toBe(7);
    expect(root.exportedAt).toBeUndefined();
    expect(root.checklists[0].lastResetBy).toBeNull();
    expect(root.checklists[0].sortOrder).toBe(1000);
    expect(root.checklists[0].items[0].checkedAt).toBe('2026-11-28T07:02:00.000Z');
    expect(root.checklists[0].items[0].checkedBy).toBeNull();
    expect(root.checklists[0].items[0].icon).toBeNull();
    expect(root.checklists[0].items[0].weekdays).toBeNull();
  });

  it('第1段階（schemaVersion 1）のデータを読み込め、次に保存すると v7 で書く', async () => {
    const v1 = {
      schemaVersion: 1,
      checklists: [
        {
          id: 'c1',
          name: '保育園',
          lastResetAt: '2026-11-28T06:50:00.000Z',
          createdAt: '2026-11-28T06:00:00.000Z',
          updatedAt: '2026-11-28T06:50:00.000Z',
          items: [
            {
              id: 'i1',
              name: '着替え',
              quantity: 3,
              sortOrder: 1000,
              checkedAt: '2026-11-28T07:00:00.000Z',
              createdAt: '2026-11-28T06:00:00.000Z',
              updatedAt: '2026-11-28T07:00:00.000Z',
            },
          ],
        },
      ],
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(v1));
    const r = newRepo();
    const [c] = await r.findAll();
    expect(c?.isItemChecked('i1')).toBe(true);
    expect(c?.lastChecked()).toEqual({ at: new Date('2026-11-28T07:00:00.000Z'), by: null });
    expect(c?.lastReset()).toEqual({ at: new Date('2026-11-28T06:50:00.000Z'), by: null });
    // 読み込んだだけでは書き換えない（移行はメモリ上だけ）
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).schemaVersion).toBe(1);
    expect(logger.warn).not.toHaveBeenCalled();
    await r.save(c!.rename('保育園（月）', at(30)));
    const root = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(root.schemaVersion).toBe(7);
    expect(root.checklists[0].lastResetBy).toBeNull();
    expect(root.checklists[0].sortOrder).toBe(1000);
    expect(root.checklists[0].items[0].checkedBy).toBeNull();
    expect(root.checklists[0].items[0].icon).toBeNull();
    expect(root.checklists[0].items[0].weekdays).toBeNull();
  });

  it('アイコンも保存して読み込める（5.7）', async () => {
    const c = list('c1', '保育園', 0).updateItem('c1-i1', { icon: 'tshirt' }, at(10));
    await repo.save(c);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).checklists[0].items[0].icon).toBe('tshirt');
    const [restored] = await newRepo().findAll();
    expect(restored?.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('誰がチェック／リセットしたかも往復変換で保たれる', async () => {
    const c = list('c1', '保育園', 0).reset(at(10), 'm2').toggleItem('c1-i1', at(11), 'm1');
    await repo.save(c);
    const loaded = await newRepo().findById('c1');
    expect(loaded?.toSnapshot()).toEqual(c.toSnapshot());
    expect(loaded?.checkOf('c1-i1')).toEqual({ at: at(11), by: 'm1' });
  });

  it('save は upsert', async () => {
    await repo.save(list('c1', '保育園', 0));
    await repo.save(list('c1', '保育園', 0).rename('旅行', at(30)));
    const all = await repo.findAll();
    expect(all.map((c) => c.name)).toEqual(['旅行']);
  });

  it('findAll は並び順（sortOrder）の昇順、同じなら作成日時の昇順（5.11）', async () => {
    await repo.save(list('b', '後', 10));
    await repo.save(list('a', '先', 0));
    expect((await repo.findAll()).map((c) => c.id)).toEqual(['a', 'b']);
    await repo.save(list('c', '一番上', 20).withSortOrder(500, at(21)));
    await repo.save(list('b', '後', 10).withSortOrder(800, at(22)));
    expect((await newRepo().findAll()).map((c) => c.id)).toEqual(['c', 'b', 'a']);
  });

  it('v5 のデータは作成日時の順に並び順を振って読む（5.11）', async () => {
    const v5list = (id: string, createdAt: string) => ({
      id,
      name: id,
      lastResetAt: null,
      lastResetBy: null,
      createdAt,
      updatedAt: createdAt,
      items: [],
    });
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 5,
        checklists: [v5list('later', '2026-11-28T08:00:00.000Z'), v5list('first', '2026-11-28T07:00:00.000Z')],
      }),
    );
    const all = await newRepo().findAll();
    expect(all.map((c) => [c.id, c.sortOrder])).toEqual([
      ['first', 1000],
      ['later', 2000],
    ]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('delete（存在しなくてもエラーにしない）', async () => {
    await repo.save(list('c1', '保育園', 0));
    await repo.save(list('c2', '旅行', 5));
    await repo.delete('c1');
    await expect(repo.delete('nope')).resolves.toBeUndefined();
    expect((await newRepo().findAll()).map((c) => c.id)).toEqual(['c2']);
  });

  it('replaceAll で全件置き換え', async () => {
    await repo.save(list('c1', '保育園', 0));
    await repo.replaceAll([list('c2', '旅行', 5), list('c3', '公園', 6)]);
    expect((await newRepo().findAll()).map((c) => c.id)).toEqual(['c2', 'c3']);
  });

  it('書き込みに失敗したら元のデータが残り、例外になる', async () => {
    await repo.save(list('c1', '保育園', 0));
    const before = storage.getItem(STORAGE_KEY);
    storage.failWrites = true;
    const events: ChecklistChangeEvent[] = [];
    repo.subscribe((e) => events.push(e));
    await expect(repo.replaceAll([])).rejects.toThrow();
    await expect(repo.save(list('c2', '旅行', 5))).rejects.toThrow();
    expect(storage.getItem(STORAGE_KEY)).toBe(before);
    expect(events).toEqual([]);
  });

  describe('subscribe', () => {
    it('save / delete / replaceAll を通知し、解除できる', async () => {
      const events: ChecklistChangeEvent[] = [];
      const unsubscribe = repo.subscribe((e) => events.push(e));
      await repo.save(list('c1', '保育園', 0));
      await repo.delete('c1');
      await repo.delete('c1'); // 存在しないので通知しない
      await repo.replaceAll([]);
      unsubscribe();
      await repo.save(list('c2', '旅行', 0));
      expect(events).toEqual([{ type: 'saved', id: 'c1' }, { type: 'deleted', id: 'c1' }, { type: 'replacedAll' }]);
    });

    it('別タブの変更（storage イベント）を replacedAll として通知する', () => {
      const events: ChecklistChangeEvent[] = [];
      repo.subscribe((e) => events.push(e));
      win.dispatch({ key: STORAGE_KEY, storageArea: storage });
      win.dispatch({ key: null }); // clear()
      win.dispatch({ key: 'other-key', storageArea: storage });
      win.dispatch({ key: STORAGE_KEY, storageArea: new FakeStorage() }); // sessionStorage など
      expect(events).toEqual([{ type: 'replacedAll' }, { type: 'replacedAll' }]);
    });

    it('storage イベントは購読者がいるときだけ購読する', () => {
      expect(win.listeners.size).toBe(0);
      const u1 = repo.subscribe(() => {});
      const u2 = repo.subscribe(() => {});
      expect(win.listeners.size).toBe(1);
      u1();
      u1();
      expect(win.listeners.size).toBe(1);
      u2();
      expect(win.listeners.size).toBe(0);
    });
  });

  describe('壊れたデータ', () => {
    async function seedValidAndCorrupt(): Promise<string> {
      await repo.save(list('c1', '保育園', 0));
      await repo.save(list('c2', '旅行', 5));
      const root = JSON.parse(storage.getItem(STORAGE_KEY)!);
      root.checklists[1].items[0].quantity = 'たくさん';
      const raw = JSON.stringify(root);
      storage.setItem(STORAGE_KEY, raw);
      return raw;
    }

    it('壊れたリストは読み飛ばし、console.warn し、生データを退避する', async () => {
      const raw = await seedValidAndCorrupt();
      const all = await newRepo().findAll();
      expect(all.map((c) => c.id)).toEqual(['c1']);
      expect(logger.warn).toHaveBeenCalled();
      const backupKey = `${CORRUPTED_KEY_PREFIX}2026-11-28T12:00:00.000Z`;
      expect(storage.getItem(backupKey)).toBe(raw);
    });

    it('退避後は本体を読めたリストだけで書き直す（次回は警告しない）', async () => {
      await seedValidAndCorrupt();
      const r = newRepo();
      await r.findAll();
      logger.warn.mockClear();
      expect((await r.findAll()).map((c) => c.id)).toEqual(['c1']);
      expect(logger.warn).not.toHaveBeenCalled();
      expect(JSON.parse(storage.getItem(STORAGE_KEY)!).checklists).toHaveLength(1);
    });

    it('同じ時刻に退避が重なってもキーを上書きしない', async () => {
      await seedValidAndCorrupt();
      await newRepo().findAll();
      storage.setItem(STORAGE_KEY, '{broken');
      await newRepo().findAll();
      const backups = storage.keys().filter((k) => k.startsWith(CORRUPTED_KEY_PREFIX));
      expect(backups).toEqual([
        `${CORRUPTED_KEY_PREFIX}2026-11-28T12:00:00.000Z`,
        `${CORRUPTED_KEY_PREFIX}2026-11-28T12:00:00.000Z-1`,
      ]);
      expect(storage.getItem(backups[1]!)).toBe('{broken');
    });

    it.each([
      ['JSON でない', '{broken'],
      ['root が配列', '[]'],
      ['schemaVersion が不正', '{"schemaVersion": 1.5, "checklists": []}'],
      ['schemaVersion がない', '{"checklists": []}'],
      ['checklists が配列でない', '{"schemaVersion": 1, "checklists": {}}'],
    ])('root が壊れている（%s）ときは空として扱い、退避する', async (_label, raw) => {
      storage.setItem(STORAGE_KEY, raw);
      expect(await newRepo().findAll()).toEqual([]);
      expect(storage.getItem(`${CORRUPTED_KEY_PREFIX}2026-11-28T12:00:00.000Z`)).toBe(raw);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('ID が重複したリストは後のものを読み飛ばす', async () => {
      await repo.save(list('c1', '保育園', 0));
      const root = JSON.parse(storage.getItem(STORAGE_KEY)!);
      root.checklists.push({ ...root.checklists[0], name: '重複' });
      storage.setItem(STORAGE_KEY, JSON.stringify(root));
      expect((await newRepo().findAll()).map((c) => c.name)).toEqual(['保育園']);
    });

    it('退避できない（容量不足など）ときは本体を書き換えない', async () => {
      const raw = await seedValidAndCorrupt();
      storage.failWrites = true;
      expect((await newRepo().findAll()).map((c) => c.id)).toEqual(['c1']);
      expect(storage.getItem(STORAGE_KEY)).toBe(raw);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('読み飛ばしたことを takeSkippedDataReport で1回だけ報告する（退避済み）', async () => {
      await seedValidAndCorrupt();
      const r = newRepo();
      expect(await r.takeSkippedDataReport()).toBeNull();
      await r.findAll();
      expect(await r.takeSkippedDataReport()).toEqual({ backedUp: true });
      expect(await r.takeSkippedDataReport()).toBeNull();
      await r.findAll();
      expect(await r.takeSkippedDataReport()).toBeNull();
    });

    it('root ごと壊れていたときも報告する', async () => {
      storage.setItem(STORAGE_KEY, '{broken');
      const r = newRepo();
      expect(await r.findById('x')).toBeNull();
      expect(await r.takeSkippedDataReport()).toEqual({ backedUp: true });
    });

    it('退避できなかったときは backedUp: false で、繰り返し読み飛ばしても報告は1回だけ', async () => {
      await seedValidAndCorrupt();
      storage.failWrites = true;
      const r = newRepo();
      await r.findAll();
      await r.findAll();
      expect(await r.takeSkippedDataReport()).toEqual({ backedUp: false });
      await r.findAll();
      expect(await r.takeSkippedDataReport()).toBeNull();
    });

    it('壊れたデータがなければ報告しない', async () => {
      await repo.save(list('c1', '保育園', 0));
      const r = newRepo();
      await r.findAll();
      expect(await r.takeSkippedDataReport()).toBeNull();
    });

    it('壊れたデータがあっても保存はできる', async () => {
      await seedValidAndCorrupt();
      const r = newRepo();
      await r.save(list('c3', '公園', 9));
      expect((await newRepo().findAll()).map((c) => c.id)).toEqual(['c1', 'c3']);
    });
  });

  describe('アプリより新しい schemaVersion のデータ', () => {
    const newer = '{"schemaVersion":8,"checklists":[]}';

    it('読み込みは NewerDataVersionError になり、退避も書き直しもしない', async () => {
      storage.setItem(STORAGE_KEY, newer);
      const r = newRepo();
      const error = await r.findAll().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NewerDataVersionError);
      expect((error as NewerDataVersionError).schemaVersion).toBe(8);
      expect((error as Error).message).toBe('新しいバージョンのデータです。アプリを再読み込みしてください');
      await expect(r.findById('x')).rejects.toBeInstanceOf(NewerDataVersionError);
      expect(storage.keys()).toEqual([STORAGE_KEY]);
      expect(storage.getItem(STORAGE_KEY)).toBe(newer);
      expect(logger.warn).not.toHaveBeenCalled();
      expect(await r.takeSkippedDataReport()).toBeNull();
    });

    it('save / delete / replaceAll も拒否し、新しいデータを上書きしない', async () => {
      storage.setItem(STORAGE_KEY, newer);
      const r = newRepo();
      const events: ChecklistChangeEvent[] = [];
      r.subscribe((e) => events.push(e));
      await expect(r.save(list('c1', '保育園', 0))).rejects.toBeInstanceOf(NewerDataVersionError);
      await expect(r.delete('c1')).rejects.toBeInstanceOf(NewerDataVersionError);
      await expect(r.replaceAll([list('c2', '旅行', 0)])).rejects.toBeInstanceOf(NewerDataVersionError);
      expect(storage.getItem(STORAGE_KEY)).toBe(newer);
      expect(storage.keys()).toEqual([STORAGE_KEY]);
      expect(events).toEqual([]);
    });

    it('リストの中身が今の形式で読めなくても、新しい形式なら壊れたデータとは扱わない', async () => {
      const raw = JSON.stringify({ schemaVersion: 8, checklists: [{ id: 'c1', unknownField: true }] });
      storage.setItem(STORAGE_KEY, raw);
      await expect(newRepo().findAll()).rejects.toBeInstanceOf(NewerDataVersionError);
      expect(storage.getItem(STORAGE_KEY)).toBe(raw);
    });
  });
});
