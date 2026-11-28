import { describe, expect, it } from 'vitest';
import { createServices } from './composition';
import { InMemoryChecklistRepository } from './infrastructure/repository/InMemoryChecklistRepository';
import { STORAGE_KEY } from './infrastructure/repository/LocalStorageChecklistRepository';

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

  it('リポジトリを差し替えられる', async () => {
    const repository = new InMemoryChecklistRepository();
    const { checklistService } = createServices({ repository });
    await checklistService.createChecklist('旅行');
    expect((await repository.findAll()).map((c) => c.name)).toEqual(['旅行']);
  });
});
