import { describe, expect, it, vi } from 'vitest';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import { LocalStorageStampRepository, STAMPS_STORAGE_KEY } from './LocalStorageStampRepository';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const now = new Date('2026-12-10T11:00:00.000Z');
const day = LocalDate.parse('2026-12-11');

describe('LocalStorageStampRepository（design.md 5.15）', () => {
  it('何も無ければ空', async () => {
    expect((await new LocalStorageStampRepository(new MemoryStorage()).load()).count).toBe(0);
  });

  it('押す → 読み込みで同じになり、形式は schemaVersion 1', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageStampRepository(storage);
    const book = await repo.addIfAbsent(day, now);
    expect(book.count).toBe(1);
    expect(await new LocalStorageStampRepository(storage).load()).toEqual(book);
    expect(JSON.parse(storage.getItem(STAMPS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 1,
      stamps: [{ day: '2026-12-11', stampedAt: '2026-12-10T11:00:00.000Z' }],
    });
  });

  it('同じ日をもう一度押しても書き込まない・通知しない', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageStampRepository(storage);
    await repo.addIfAbsent(day, now);
    const listener = vi.fn();
    repo.subscribe(listener);
    const setItem = vi.spyOn(storage, 'setItem');
    await repo.addIfAbsent(day, new Date('2026-12-10T12:00:00Z'));
    expect(setItem).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it('押したら通知する', async () => {
    const repo = new LocalStorageStampRepository(new MemoryStorage());
    const listener = vi.fn();
    repo.subscribe(listener);
    await repo.addIfAbsent(day, now);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('壊れていれば空として扱い、次に押したときに書き直す', async () => {
    for (const broken of ['not json', JSON.stringify({ schemaVersion: 1, stamps: {} }), JSON.stringify({ schemaVersion: 1, stamps: [{ day: '2026-02-30', stampedAt: now.toISOString() }] })]) {
      const storage = new MemoryStorage();
      storage.setItem(STAMPS_STORAGE_KEY, broken);
      const repo = new LocalStorageStampRepository(storage, { logger: { warn: vi.fn() } });
      expect(await repo.load()).toEqual(StampBook.empty());
      await repo.addIfAbsent(day, now);
      expect((await repo.load()).count).toBe(1);
    }
  });

  it('新しい schemaVersion は読まず・上書きしない', async () => {
    const storage = new MemoryStorage();
    storage.setItem(STAMPS_STORAGE_KEY, JSON.stringify({ schemaVersion: 2 }));
    const repo = new LocalStorageStampRepository(storage);
    await expect(repo.load()).rejects.toBeInstanceOf(NewerDataVersionError);
    await expect(repo.addIfAbsent(day, now)).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.getItem(STAMPS_STORAGE_KEY)).toBe('{"schemaVersion":2}');
  });
});
