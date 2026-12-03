import { describe, expect, it, vi } from 'vitest';
import { LocalSkyPreferenceStore, SKY_ALWAYS_MOVE_KEY } from './LocalSkyPreferenceStore';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe('LocalSkyPreferenceStore', () => {
  it('既定はオン', () => {
    expect(new LocalSkyPreferenceStore(new MemoryStorage()).alwaysMove()).toBe(true);
    expect(new LocalSkyPreferenceStore(null).alwaysMove()).toBe(true);
  });

  it('保存 → 読み込みで同じになる', () => {
    const storage = new MemoryStorage();
    new LocalSkyPreferenceStore(storage).setAlwaysMove(false);
    expect(storage.getItem(SKY_ALWAYS_MOVE_KEY)).toBe('false');
    expect(new LocalSkyPreferenceStore(storage).alwaysMove()).toBe(false);
    new LocalSkyPreferenceStore(storage).setAlwaysMove(true);
    expect(new LocalSkyPreferenceStore(storage).alwaysMove()).toBe(true);
  });

  it('"false" 以外の値・読めないときはオン', () => {
    const storage = new MemoryStorage();
    storage.setItem(SKY_ALWAYS_MOVE_KEY, 'no');
    expect(new LocalSkyPreferenceStore(storage).alwaysMove()).toBe(true);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(new LocalSkyPreferenceStore(broken).alwaysMove()).toBe(true);
  });

  it('書けなくても警告だけで、この起動の間は選んだ値を使う', () => {
    const warn = vi.fn();
    const store = new LocalSkyPreferenceStore({ getItem: () => null, setItem: () => { throw new Error('full'); } }, { warn });
    store.setAlwaysMove(false);
    expect(store.alwaysMove()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
