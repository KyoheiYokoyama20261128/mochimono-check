import { describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './persistentStorage';

const manager = (impl: Partial<StorageManager>) => impl as StorageManager;

describe('requestPersistentStorage', () => {
  it('まだ永続化されていなければ persist() を呼ぶ', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    await expect(requestPersistentStorage(manager({ persist, persisted: async () => false }))).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('すでに永続化済みなら persist() を呼ばない', async () => {
    const persist = vi.fn();
    await expect(requestPersistentStorage(manager({ persist, persisted: async () => true }))).resolves.toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('API がない・失敗したときは false（例外を投げない）', async () => {
    await expect(requestPersistentStorage(undefined)).resolves.toBe(false);
    await expect(requestPersistentStorage(manager({}))).resolves.toBe(false);
    await expect(
      requestPersistentStorage(manager({ persist: vi.fn().mockRejectedValue(new Error('x')) })),
    ).resolves.toBe(false);
  });
});
