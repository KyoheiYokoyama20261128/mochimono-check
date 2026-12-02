import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { ADVICE_SETTINGS_STORAGE_KEY, LocalStorageAdviceSettingsRepository } from './LocalStorageAdviceSettingsRepository';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const now = new Date('2026-12-01T10:00:00Z');

describe('LocalStorageAdviceSettingsRepository', () => {
  it('何も無ければ既定の設定', async () => {
    expect(await new LocalStorageAdviceSettingsRepository(new MemoryStorage()).load()).toEqual(AdviceSettings.defaults());
  });

  it('保存 → 読み込みで同じになる（ローカルモードでは誰がを記録しない）', async () => {
    const storage = new MemoryStorage();
    const s = AdviceSettings.defaults().update(
      { audienceKeywords: ['さくら', '全体'], adviceTarget: 'selected', adviceChecklistIds: ['a'], noDayOffChecklistIds: ['b'], useAi: false },
      null,
      now,
    );
    await new LocalStorageAdviceSettingsRepository(storage).save(s);
    expect(await new LocalStorageAdviceSettingsRepository(storage).load()).toEqual(s);
    expect(JSON.parse(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 1,
      audienceKeywords: ['さくら', '全体'],
      adviceTarget: 'selected',
      adviceChecklistIds: ['a'],
      noDayOffChecklistIds: ['b'],
      useAi: false,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('壊れていれば既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, adviceTarget: 'x' }));
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('新しい schemaVersion は読まず・上書きしない', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 2 }));
    const repo = new LocalStorageAdviceSettingsRepository(storage);
    await expect(repo.load()).rejects.toBeInstanceOf(NewerDataVersionError);
    await expect(repo.save(AdviceSettings.defaults())).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)).toBe('{"schemaVersion":2}');
  });
});
