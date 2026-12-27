import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { Checklist } from '../../domain/checklist/Checklist';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { sourceEntry } from '../../domain/info/infoTestHelpers';
import { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import { FixedClock } from '../../testing/fakes';
import { LocalStorageAdviceSettingsRepository } from '../repository/LocalStorageAdviceSettingsRepository';
import { LocalStorageChecklistRepository, type StorageLike } from '../repository/LocalStorageChecklistRepository';
import { LocalStorageInfoRepository } from '../repository/LocalStorageInfoRepository';
import { LocalStorageStampRepository, STAMPS_STORAGE_KEY } from '../repository/LocalStorageStampRepository';
import { RepositoryBackupStore } from './RepositoryBackupStore';

const NOW = new Date('2026-12-27T12:00:00.000Z');

class MemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();
  /** このキーへの書き込みは容量超過にする */
  failKey: string | null = null;
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (key === this.failKey) throw new DOMException('quota', 'QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const contents = (n: number) => ({
  checklists: [Checklist.create({ id: `c${n}`, name: `リスト${n}`, now: NOW })],
  sources: [sourceEntry(`s${n}`, [{ id: `e${n}` }])],
  settings: AdviceSettings.defaults().update({ audienceKeywords: [`語${n}`] }, null, NOW),
  stamps: StampBook.of([{ day: LocalDate.of(2026, 12, n), stampedAt: NOW }]),
});

async function setUp() {
  const storage = new MemoryStorage();
  const clock = new FixedClock(NOW);
  const logger = { warn: vi.fn() };
  const store = new RepositoryBackupStore(
    {
      checklists: new LocalStorageChecklistRepository(storage, { clock }),
      info: new LocalStorageInfoRepository(storage, { clock }),
      settings: new LocalStorageAdviceSettingsRepository(storage),
      stamps: new LocalStorageStampRepository(storage),
    },
    logger,
  );
  await store.restore(contents(1));
  return { storage, store, logger };
}

describe('RepositoryBackupStore（ローカルモード。design.md 5.21）', () => {
  it('リスト・資料・設定は置き換え、スタンプは足す', async () => {
    const { store } = await setUp();
    await store.restore(contents(2));
    const after = await store.load();
    expect(after.checklists.map((c) => c.id)).toEqual(['c2']);
    expect(after.sources!.map((s) => s.id)).toEqual(['s2']);
    expect(after.settings!.audience.words).toEqual(['語2']);
    expect(after.stamps!.stamps.map((s) => s.day.day)).toEqual([1, 2]);
  });

  it.each(['mochimono-check:v1', 'mochimono-check:advice-settings:v1', 'mochimono-check:info:v1', STAMPS_STORAGE_KEY])(
    '%s に書けなければ、書いた分も元に戻してエラーにする',
    async (key) => {
      const { storage, store, logger } = await setUp();
      const before = new Map(storage.map);
      storage.failKey = key;
      await expect(store.restore(contents(2))).rejects.toThrow('quota');
      expect(storage.map).toEqual(before);
      expect(logger.warn).not.toHaveBeenCalled();
    },
  );

  it('新しい形式のデータがあれば、何も書かずに NewerDataVersionError', async () => {
    const { storage, store } = await setUp();
    storage.map.set(STAMPS_STORAGE_KEY, JSON.stringify({ schemaVersion: 99, stamps: [] }));
    const before = new Map(storage.map);
    await expect(store.restore(contents(2))).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.map).toEqual(before);
  });

  it('期間の終わりが13か月より前の資料は残さない', async () => {
    const { store } = await setUp();
    const { YearMonth, YearMonthRange } = await import('../../domain/info/YearMonth');
    const old = sourceEntry('old', [{ id: 'e-old' }], { fields: { period: YearMonthRange.month(YearMonth.of(2025, 10)) } });
    await store.restore({ ...contents(2), sources: [old, ...contents(2).sources] });
    expect((await store.load()).sources!.map((s) => s.id)).toEqual(['s2']);
  });
});
