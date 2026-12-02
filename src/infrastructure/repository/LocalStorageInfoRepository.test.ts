import { describe, expect, it, vi } from 'vitest';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { d, FY2026, sourceEntry } from '../../domain/info/infoTestHelpers';
import { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import { INFO_CORRUPTED_KEY_PREFIX, INFO_STORAGE_KEY, LocalStorageInfoRepository } from './LocalStorageInfoRepository';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const clock = { now: () => new Date('2026-12-01T15:30:00Z') }; // 日本時間 12/2 0:30
const quiet = { warn: vi.fn() };
const make = (storage = new MemoryStorage()) => ({ storage, repo: new LocalStorageInfoRepository(storage, { clock, logger: quiet }) });

const sample = () =>
  sourceEntry(
    's1',
    [
      { id: 'a', date: d('2026-12-01'), heading: '給食', targets: ['さくら組'], content: 'ごはん' },
      { id: 'b', month: YearMonth.of(2026, 12), content: '避難訓練' },
      { id: 'c', content: 'お知らせ' },
    ],
    { actor: 'm1', fields: { method: 'pdf', fileName: '12月.pdf' } },
  );

describe('LocalStorageInfoRepository', () => {
  it('保存 → 読み込みで同じになる（日付は時差でずれない）', async () => {
    const { storage, repo } = make();
    const s = sample();
    await repo.saveSource(s);
    const json = JSON.parse(storage.getItem(INFO_STORAGE_KEY) ?? '') as { schemaVersion: number; sources: { entries: { date: string | null; month: string | null }[] }[] };
    expect(json.schemaVersion).toBe(1);
    expect(json.sources[0]?.entries.map((e) => [e.date, e.month])).toEqual([
      ['2026-12-01', null],
      [null, '2026-12'],
      [null, null],
    ]);
    const loaded = (await make(storage).repo.load()).find('s1');
    expect(loaded?.source.toSnapshot()).toEqual(s.source.toSnapshot());
    expect(loaded?.entries.map((e) => e.toSnapshot())).toEqual(s.entries.map((e) => e.toSnapshot()));
  });

  it('同じ id は置き換え、削除は無くてもエラーにしない', async () => {
    const { repo } = make();
    await repo.saveSource(sample());
    await repo.saveSource(sourceEntry('s1', [{ content: '新' }]));
    expect((await repo.load()).find('s1')?.entries.map((e) => e.content)).toEqual(['新']);
    await repo.deleteSource('s1');
    await repo.deleteSource('none');
    expect((await repo.load()).isEmpty).toBe(true);
  });

  it('保存のたびに期間の終わりが13か月より前の資料を消す', async () => {
    const { repo } = make();
    const old = sourceEntry('old', [{}], { fields: { period: YearMonthRange.month(YearMonth.of(2025, 10)) } });
    const kept = sourceEntry('kept', [{}], { fields: { period: YearMonthRange.month(YearMonth.of(2025, 11)) } });
    await repo.saveSource(old);
    expect((await repo.load()).isEmpty).toBe(true);
    await repo.saveSource(kept);
    await repo.saveSource(sourceEntry('year', [{}], { fields: { period: FY2026 } }));
    expect((await repo.load()).items.map((x) => x.id).sort()).toEqual(['kept', 'year']);
  });

  it('壊れた資料は読み飛ばし、元のデータを退避して書き直す', async () => {
    const { storage, repo } = make();
    await repo.saveSource(sample());
    const root = JSON.parse(storage.getItem(INFO_STORAGE_KEY) ?? '') as { sources: unknown[] };
    root.sources.push({ id: 'bad', title: '' }, (root.sources[0] as object));
    const raw = JSON.stringify(root);
    storage.setItem(INFO_STORAGE_KEY, raw);
    const lib = await repo.load();
    expect(lib.items.map((x) => x.id)).toEqual(['s1']);
    const backup = [...storage.map.keys()].find((k) => k.startsWith(INFO_CORRUPTED_KEY_PREFIX));
    expect(backup).toBe(`${INFO_CORRUPTED_KEY_PREFIX}2026-12-01T15:30:00.000Z`);
    expect(storage.getItem(backup ?? '')).toBe(raw);
    expect((JSON.parse(storage.getItem(INFO_STORAGE_KEY) ?? '') as { sources: unknown[] }).sources).toHaveLength(1);
  });

  it('壊れた JSON は空として扱い、退避する', async () => {
    const { storage, repo } = make();
    storage.setItem(INFO_STORAGE_KEY, '{oops');
    expect((await repo.load()).isEmpty).toBe(true);
    expect([...storage.map.values()]).toContain('{oops');
  });

  it('新しい形式のデータは読み書きを拒否し、書き換えない', async () => {
    const { storage, repo } = make();
    const raw = JSON.stringify({ schemaVersion: 99, sources: [] });
    storage.setItem(INFO_STORAGE_KEY, raw);
    await expect(repo.load()).rejects.toBeInstanceOf(NewerDataVersionError);
    await expect(repo.saveSource(sample())).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.getItem(INFO_STORAGE_KEY)).toBe(raw);
  });

  it('自分の保存と別タブの変更を通知する', async () => {
    const listeners: ((e: { key: string | null }) => void)[] = [];
    const eventSource = {
      addEventListener: (_: 'storage', l: (e: { key: string | null }) => void) => listeners.push(l),
      removeEventListener: vi.fn(),
    };
    const repo = new LocalStorageInfoRepository(new MemoryStorage(), { clock, logger: quiet, eventSource });
    const listener = vi.fn();
    const off = repo.subscribe(listener);
    await repo.saveSource(sample());
    listeners[0]?.({ key: INFO_STORAGE_KEY });
    listeners[0]?.({ key: 'other' });
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });
});
