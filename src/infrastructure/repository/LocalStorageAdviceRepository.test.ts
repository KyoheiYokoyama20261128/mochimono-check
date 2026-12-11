import { describe, expect, it, vi } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { Advice, basisOf, RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import type { DayLabel } from '../../domain/advice/targetDate';
import { context, entry } from '../../domain/advice/testHelpers';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { LocalDate } from '../../domain/shared/LocalDate';
import { ADVICE_STORAGE_KEY, LocalStorageAdviceRepository } from './LocalStorageAdviceRepository';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const template = AdviceTemplate.of(ADVICE_TEMPLATE);
const quiet = { warn: vi.fn() };

function advice(checklistId: string, date: LocalDate, text = '雨の予報です。', dayLabel: DayLabel = 'tomorrow'): Advice {
  return Advice.create({
    checklistId,
    date,
    template,
    texts: { note: text },
    source: 'rule',
    fallbackReason: null,
    basis: basisOf(context({ date, dayLabel, entries: [entry('上履きを持ち帰ります', { heading: '持ち物' })], notices: [entry('n')] }), [0]),
    generatedAt: new Date('2026-12-01T03:04:05.678Z'),
  });
}

const d = LocalDate.of(2026, 12, 2);

describe('LocalStorageAdviceRepository', () => {
  it('保存 → 読み込みで同じになる（日付は時差でずれない）', async () => {
    const storage = new MemoryStorage();
    const a = advice('list-1', d);
    await new LocalStorageAdviceRepository(storage).saveIfAbsent(a);
    const read = await new LocalStorageAdviceRepository(storage).find('list-1', d);
    expect(read).toEqual(a);
    expect(JSON.parse(storage.getItem(ADVICE_STORAGE_KEY)!).advices[0].date).toBe('2026-12-02');
  });

  it('「お休み明け」のアドバイスも往復で同じになる', async () => {
    const storage = new MemoryStorage();
    const a = advice('list-1', LocalDate.of(2026, 12, 7), '雨の予報です。', 'afterDayOff');
    await new LocalStorageAdviceRepository(storage).saveIfAbsent(a);
    const read = await new LocalStorageAdviceRepository(storage).find('list-1', a.date);
    expect(read?.basis.dayLabel).toBe('afterDayOff');
    expect(read).toEqual(a);
  });

  it('saveIfAbsent は保存済みを返し、上書きしない', async () => {
    const repo = new LocalStorageAdviceRepository(new MemoryStorage());
    const first = await repo.saveIfAbsent(advice('list-1', d, '一回目'));
    const second = await repo.saveIfAbsent(advice('list-1', d, '二回目'));
    expect(second).toEqual(first);
    expect(await repo.findByDate(d)).toHaveLength(1);
  });

  it('リストごとに別に保存する', async () => {
    const repo = new LocalStorageAdviceRepository(new MemoryStorage());
    await repo.saveIfAbsent(advice('list-1', d));
    await repo.saveIfAbsent(advice('list-2', d));
    expect((await repo.findByDate(d)).map((a) => a.checklistId)).toEqual(['list-1', 'list-2']);
  });

  it('replace は回数を増やして置き換え、上限を超えると拒否して何も変えない', async () => {
    const repo = new LocalStorageAdviceRepository(new MemoryStorage());
    await repo.saveIfAbsent(advice('list-1', d, '最初'));
    for (let i = 1; i <= 3; i++) expect((await repo.replace(advice('list-1', d, `作り直し${i}`), 3)).regenerationCount).toBe(i);
    await expect(repo.replace(advice('list-1', d, '4回目'), 3)).rejects.toBeInstanceOf(RegenerationLimitError);
    expect((await repo.find('list-1', d))?.sections[0]?.text).toBe('作り直し3');
  });

  it('保持日数より古いものは保存のときに消す', async () => {
    const repo = new LocalStorageAdviceRepository(new MemoryStorage(), { retentionDays: 14 });
    await repo.saveIfAbsent(advice('list-1', d.plusDays(-15)));
    await repo.saveIfAbsent(advice('list-1', d.plusDays(-14)));
    await repo.saveIfAbsent(advice('list-1', d));
    expect(await repo.find('list-1', d.plusDays(-15))).toBeNull();
    expect(await repo.find('list-1', d.plusDays(-14))).not.toBeNull();
  });

  it('壊れた行は読み飛ばす・壊れた JSON は空として扱う', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageAdviceRepository(storage, { logger: quiet });
    await repo.saveIfAbsent(advice('list-1', d));
    const root = JSON.parse(storage.getItem(ADVICE_STORAGE_KEY)!);
    root.advices.push({ checklistId: 'x', date: '2026-02-30' }, 'bad');
    storage.setItem(ADVICE_STORAGE_KEY, JSON.stringify(root));
    expect(await repo.findByDate(d)).toHaveLength(1);
    storage.setItem(ADVICE_STORAGE_KEY, '{');
    expect(await repo.findByDate(d)).toEqual([]);
  });

  it('UV 指数・日の入りも往復で同じになる。無い（取れなかった）ときは null（Q-A45）', async () => {
    const storage = new MemoryStorage();
    const a = advice('list-1', d);
    await new LocalStorageAdviceRepository(storage).saveIfAbsent(a);
    const read = await new LocalStorageAdviceRepository(storage).find('list-1', d);
    expect([read?.basis.weather.uvIndexMax, read?.basis.weather.sunset]).toEqual([2.5, '16:29']);
    expect(JSON.parse(storage.getItem(ADVICE_STORAGE_KEY)!).schemaVersion).toBe(2);
  });

  it('v1（UV 指数・日の入りの無い形）を v2 に移行して読む（Q-A45）', async () => {
    const storage = new MemoryStorage();
    await new LocalStorageAdviceRepository(storage).saveIfAbsent(advice('list-1', d));
    const root = JSON.parse(storage.getItem(ADVICE_STORAGE_KEY)!);
    delete root.advices[0].basis.weather.uvIndexMax;
    delete root.advices[0].basis.weather.sunset;
    root.schemaVersion = 1;
    root.advices.push('bad');
    storage.setItem(ADVICE_STORAGE_KEY, JSON.stringify(root));
    const read = await new LocalStorageAdviceRepository(storage, { logger: quiet }).find('list-1', d);
    expect(read?.basis.weather.uvIndexMax).toBeNull();
    expect(read?.basis.weather.sunset).toBeNull();
    expect(read?.basis.weather.tempMax).toBe(15);
  });

  it('日の入りが時刻でない行は読み飛ばす', async () => {
    const storage = new MemoryStorage();
    await new LocalStorageAdviceRepository(storage).saveIfAbsent(advice('list-1', d));
    const root = JSON.parse(storage.getItem(ADVICE_STORAGE_KEY)!);
    root.advices[0].basis.weather.sunset = '2026-12-02T16:29';
    storage.setItem(ADVICE_STORAGE_KEY, JSON.stringify(root));
    expect(await new LocalStorageAdviceRepository(storage, { logger: quiet }).find('list-1', d)).toBeNull();
  });

  it('新しい schemaVersion は NewerDataVersionError', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_STORAGE_KEY, JSON.stringify({ schemaVersion: 99, advices: [] }));
    await expect(new LocalStorageAdviceRepository(storage).findByDate(d)).rejects.toBeInstanceOf(NewerDataVersionError);
  });

  it('保存と別タブの変更を通知する', async () => {
    const storage = new MemoryStorage();
    let handler: ((e: { key: string | null }) => void) | null = null;
    const eventSource = {
      addEventListener: (_: 'storage', l: (e: { key: string | null }) => void) => (handler = l),
      removeEventListener: () => (handler = null),
    };
    const repo = new LocalStorageAdviceRepository(storage, { eventSource });
    const listener = vi.fn();
    const off = repo.subscribe(listener);
    await repo.saveIfAbsent(advice('list-1', d));
    handler!({ key: ADVICE_STORAGE_KEY });
    handler!({ key: 'other' });
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    expect(handler).toBeNull();
  });
});
