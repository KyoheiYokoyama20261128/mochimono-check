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
    const s = AdviceSettings.defaults()
      .update(
        { audienceKeywords: ['さくら', '全体'], adviceTarget: 'selected', adviceChecklistIds: ['a'], noDayOffChecklistIds: ['b'], useAi: false },
        null,
        now,
      )
      .withKeywordUsed('さくら', 'swim', false, null, now)
      .withSourceUsed('src-1', 'swim', false, null, now);
    await new LocalStorageAdviceSettingsRepository(storage).save(s);
    expect(await new LocalStorageAdviceSettingsRepository(storage).load()).toEqual(s);
    expect(JSON.parse(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 2,
      audienceKeywords: ['さくら', '全体'],
      adviceTarget: 'selected',
      adviceChecklistIds: ['a'],
      noDayOffChecklistIds: ['b'],
      keywordExclusions: [{ word: 'さくら', checklistIds: ['swim'] }],
      sourceExclusions: [{ sourceId: 'src-1', checklistIds: ['swim'] }],
      useAi: false,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('v1 は v2 に移行して読む（リストごとの指定は空＝すべてのリストで使う）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        audienceKeywords: ['さくら、幼児'],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        useAi: true,
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.audience.words).toEqual(['さくら', '幼児']);
    expect(s.toSnapshot().keywordExclusions).toEqual([]);
    expect(s.toSnapshot().sourceExclusions).toEqual([]);
    expect(s.audienceFor('any').words).toEqual(['さくら', '幼児']);
  });

  it('壊れていれば既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, adviceTarget: 'x' }));
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('新しい schemaVersion は読まず・上書きしない', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 3 }));
    const repo = new LocalStorageAdviceSettingsRepository(storage);
    await expect(repo.load()).rejects.toBeInstanceOf(NewerDataVersionError);
    await expect(repo.save(AdviceSettings.defaults())).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)).toBe('{"schemaVersion":3}');
  });
});
