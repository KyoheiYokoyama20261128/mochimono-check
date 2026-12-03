import { describe, expect, it, vi } from 'vitest';
import { LocalSkyPreferenceStore, SKY_ALWAYS_MOVE_KEY, SKY_VISIBLE_KEY } from './LocalSkyPreferenceStore';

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
  it('既定はどちらもオン', () => {
    const store = new LocalSkyPreferenceStore(new MemoryStorage());
    expect(store.isVisible()).toBe(true);
    expect(store.alwaysMove()).toBe(true);
    expect(new LocalSkyPreferenceStore(null).isVisible()).toBe(true);
  });

  it('保存 → 読み込みで同じになり、2つは別々に保存される', () => {
    const storage = new MemoryStorage();
    new LocalSkyPreferenceStore(storage).setVisible(false);
    expect(storage.getItem(SKY_VISIBLE_KEY)).toBe('false');
    const reloaded = new LocalSkyPreferenceStore(storage);
    expect(reloaded.isVisible()).toBe(false);
    expect(reloaded.alwaysMove()).toBe(true);
    reloaded.setAlwaysMove(false);
    reloaded.setVisible(true);
    expect(storage.getItem(SKY_ALWAYS_MOVE_KEY)).toBe('false');
    const again = new LocalSkyPreferenceStore(storage);
    expect(again.isVisible()).toBe(true);
    expect(again.alwaysMove()).toBe(false);
  });

  it('"false" 以外の値・読めないときはオン', () => {
    const storage = new MemoryStorage();
    storage.setItem(SKY_VISIBLE_KEY, 'no');
    expect(new LocalSkyPreferenceStore(storage).isVisible()).toBe(true);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(new LocalSkyPreferenceStore(broken).alwaysMove()).toBe(true);
  });

  it('書けなくても警告だけで、この起動の間は選んだ値を使う', () => {
    const warn = vi.fn();
    const store = new LocalSkyPreferenceStore({ getItem: () => null, setItem: () => { throw new Error('full'); } }, { warn });
    store.setVisible(false);
    expect(store.isVisible()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
