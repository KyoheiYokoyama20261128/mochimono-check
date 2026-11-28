import { describe, expect, it } from 'vitest';
import { LOCAL_UPLOAD_STATE_KEY, LocalUploadStateStorage } from './LocalUploadStateStorage';

class MemoryStorage {
  readonly data = new Map<string, string>();
  failWrites = false;
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const silent = { warn: () => {} };

describe('LocalUploadStateStorage', () => {
  it('往復変換（done / dismissed / none）', () => {
    const storage = new MemoryStorage();
    const store = new LocalUploadStateStorage(storage, silent);
    expect(store.load()).toEqual({ status: 'none' });
    const at = new Date('2026-11-28T07:30:00.000Z');
    store.save({ status: 'done', at });
    expect(storage.getItem(LOCAL_UPLOAD_STATE_KEY)).toBe('{"status":"done","at":"2026-11-28T07:30:00.000Z"}');
    expect(store.load()).toEqual({ status: 'done', at });
    store.save({ status: 'dismissed', at });
    expect(store.load()).toEqual({ status: 'dismissed', at });
    store.save({ status: 'none' });
    expect(store.load()).toEqual({ status: 'none' });
  });

  it.each(['not json', 'null', '{"status":"other","at":"2026-11-28T07:30:00.000Z"}', '{"status":"done","at":"x"}', '{"status":"done"}'])(
    '壊れた値 %s は none',
    (raw) => {
      const storage = new MemoryStorage();
      storage.setItem(LOCAL_UPLOAD_STATE_KEY, raw);
      expect(new LocalUploadStateStorage(storage, silent).load()).toEqual({ status: 'none' });
    },
  );

  it('保存に失敗しても投げない', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const store = new LocalUploadStateStorage(storage, silent);
    expect(() => store.save({ status: 'done', at: new Date() })).not.toThrow();
  });
});
