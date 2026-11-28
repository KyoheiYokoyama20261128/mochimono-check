import { describe, expect, it } from 'vitest';
import { LOCAL_UPLOAD_STATE_KEY, LocalUploadStateStorage, localUploadStateKey } from './LocalUploadStateStorage';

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
}

const silent = { warn: () => {} };

describe('LocalUploadStateStorage', () => {
  it('往復変換（done / dismissed / none）', () => {
    const storage = new MemoryStorage();
    const store = new LocalUploadStateStorage(storage, silent);
    expect(store.load('u1')).toEqual({ status: 'none' });
    const at = new Date('2026-11-28T07:30:00.000Z');
    store.save('u1', { status: 'done', at });
    expect(storage.getItem('mochimono-check:local-upload:u1')).toBe('{"status":"done","at":"2026-11-28T07:30:00.000Z"}');
    expect(store.load('u1')).toEqual({ status: 'done', at });
    store.save('u1', { status: 'dismissed', at });
    expect(store.load('u1')).toEqual({ status: 'dismissed', at });
    store.save('u1', { status: 'none' });
    expect(store.load('u1')).toEqual({ status: 'none' });
  });

  it.each(['not json', 'null', '{"status":"other","at":"2026-11-28T07:30:00.000Z"}', '{"status":"done","at":"x"}', '{"status":"done"}'])(
    '壊れた値 %s は none',
    (raw) => {
      const storage = new MemoryStorage();
      storage.setItem(localUploadStateKey('u1'), raw);
      expect(new LocalUploadStateStorage(storage, silent).load('u1')).toEqual({ status: 'none' });
    },
  );

  it('アカウントごとに別のキーに保存する', () => {
    const storage = new MemoryStorage();
    const store = new LocalUploadStateStorage(storage, silent);
    const at = new Date('2026-11-28T07:30:00.000Z');
    store.save('u1', { status: 'done', at });
    expect(store.load('u1')).toEqual({ status: 'done', at });
    expect(store.load('u2')).toEqual({ status: 'none' });
    store.save('u2', { status: 'dismissed', at });
    expect(store.load('u1')).toEqual({ status: 'done', at });
    expect(store.load('u2')).toEqual({ status: 'dismissed', at });
  });

  it('以前の版の端末で1つのキーは読まない（どのアカウントにも案内が出る）', () => {
    const storage = new MemoryStorage();
    storage.setItem(LOCAL_UPLOAD_STATE_KEY, '{"status":"done","at":"2026-11-28T07:30:00.000Z"}');
    expect(new LocalUploadStateStorage(storage, silent).load('u1')).toEqual({ status: 'none' });
  });

  it('保存に失敗しても投げない', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const store = new LocalUploadStateStorage(storage, silent);
    expect(() => store.save('u1', { status: 'done', at: new Date() })).not.toThrow();
  });
});
