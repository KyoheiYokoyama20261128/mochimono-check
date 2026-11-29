import { describe, expect, it, vi } from 'vitest';
import { Member } from './domain/household/Member';
import { createAppRuntime, createServices } from './composition';
import { InMemoryChecklistRepository } from './infrastructure/repository/InMemoryChecklistRepository';
import { STORAGE_KEY } from './infrastructure/repository/LocalStorageChecklistRepository';
import { SOUND_ENABLED_KEY } from './infrastructure/sound/LocalSoundPreferenceStore';

class MemoryStorage {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

const noEvents = { addEventListener() {}, removeEventListener() {} };

describe('test environment', () => {
  it('runs in Asia/Tokyo', () => {
    expect(new Date('2026-01-01T00:00:00Z').getHours()).toBe(9);
  });
});

describe('createServices', () => {
  it('LocalStorage リポジトリ・UUID・システム時刻で組み立てる', async () => {
    const storage = new MemoryStorage();
    const { checklistService, backupService } = createServices({ storage, eventSource: noEvents });
    const c = await checklistService.createChecklist('保育園');
    expect(c.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).checklists[0].name).toBe('保育園');
    expect((await backupService.exportAll()).fileName).toMatch(/^mochimono-check-backup-\d{8}-\d{4}\.json$/);
  });

  it('効果音の ON/OFF は storage（端末）に保存される。既定は ON', () => {
    const storage = new MemoryStorage();
    const { sound } = createServices({ storage, eventSource: noEvents });
    expect(sound.preference.isEnabled()).toBe(true);
    sound.preference.setEnabled(false);
    expect(storage.getItem(SOUND_ENABLED_KEY)).toBe('false');
    expect(createServices({ storage, eventSource: noEvents }).sound.preference.isEnabled()).toBe(false);
    // Web Audio の無い環境でも例外を投げない
    expect(() => {
      sound.preference.setEnabled(true);
      sound.player.prime();
      sound.player.play('check');
    }).not.toThrow();
  });

  it('リポジトリを差し替えられる', async () => {
    const repository = new InMemoryChecklistRepository();
    const { checklistService } = createServices({ repository });
    await checklistService.createChecklist('旅行');
    expect((await repository.findAll()).map((c) => c.name)).toEqual(['旅行']);
  });
});

describe('createAppRuntime', () => {
  const onlineConnection = { getStatus: () => 'online' as const, subscribe: () => () => {} };
  const noResume = { onResume: () => () => {} };

  it('supabase が null ならローカルモード（createServices と同じ・shared なし）', async () => {
    const storage = new MemoryStorage();
    const runtime = await createAppRuntime({ supabase: null, storage, eventSource: noEvents });
    expect(runtime.mode).toBe('local');
    if (runtime.mode !== 'local') return;
    expect(runtime.services.shared).toBeUndefined();
    await runtime.services.checklistService.createChecklist('保育園');
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).checklists[0].name).toBe('保育園');
  });

  it('設定があれば共有モード（作るだけで通信しない）', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const runtime = await createAppRuntime({
      supabase: { url: 'http://127.0.0.1:1', anonKey: 'dummy' },
      storage: new MemoryStorage(),
      eventSource: noEvents,
      connection: onlineConnection,
      lifecycle: noResume,
      share: { copy: async () => {}, share: async () => 'unsupported', canShare: () => false },
      backupFiles: { save: async () => 'downloaded', pick: async () => null },
    });
    expect(runtime.mode).toBe('shared');
    if (runtime.mode !== 'shared') return;
    const { shared } = runtime;
    expect(shared.session.getState()).toEqual({ status: 'starting' });
    const membership = { householdId: 'h1', member: Member.create({ id: 'm1', displayName: 'パパ' }) };
    const services = shared.createHouseholdServices(membership);
    expect(services.shared?.membership).toBe(membership);
    expect(services.shared?.session).toBe(shared.session);
    expect(services.shared?.household).toBe(shared.household);
    // 効果音は所属が変わっても同じもの（端末ごとの設定）
    expect(shared.createHouseholdServices(membership).sound).toBe(services.sound);
    expect(await services.checklistService.takeSkippedDataReport()).toBeNull();
    // ローカルのリストは読むだけ（空）
    expect(await shared.household.localChecklistCount()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
