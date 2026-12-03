import { describe, expect, it, vi } from 'vitest';
import { LocalParadeMotionPreferenceStore, PARADE_ALWAYS_RUN_KEY, PARADE_VISIBLE_KEY } from './LocalParadeMotionPreferenceStore';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe('LocalParadeMotionPreferenceStore', () => {
  it('既定はオン（視差効果を減らす設定でも走らせる）', () => {
    expect(new LocalParadeMotionPreferenceStore(new MemoryStorage()).alwaysRun()).toBe(true);
    expect(new LocalParadeMotionPreferenceStore(null).alwaysRun()).toBe(true);
  });

  it('保存 → 読み込みで同じになる', () => {
    const storage = new MemoryStorage();
    new LocalParadeMotionPreferenceStore(storage).setAlwaysRun(true);
    expect(storage.getItem(PARADE_ALWAYS_RUN_KEY)).toBe('true');
    expect(new LocalParadeMotionPreferenceStore(storage).alwaysRun()).toBe(true);
    new LocalParadeMotionPreferenceStore(storage).setAlwaysRun(false);
    expect(new LocalParadeMotionPreferenceStore(storage).alwaysRun()).toBe(false);
  });

  it('"false" 以外の値・読めないときはオン', () => {
    const storage = new MemoryStorage();
    storage.setItem(PARADE_ALWAYS_RUN_KEY, 'yes');
    expect(new LocalParadeMotionPreferenceStore(storage).alwaysRun()).toBe(true);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(new LocalParadeMotionPreferenceStore(broken).alwaysRun()).toBe(true);
  });

  it('表示する：既定はオン、保存 → 読み込みで同じになる', () => {
    const storage = new MemoryStorage();
    expect(new LocalParadeMotionPreferenceStore(storage).isVisible()).toBe(true);
    expect(new LocalParadeMotionPreferenceStore(null).isVisible()).toBe(true);
    new LocalParadeMotionPreferenceStore(storage).setVisible(false);
    expect(storage.getItem(PARADE_VISIBLE_KEY)).toBe('false');
    expect(new LocalParadeMotionPreferenceStore(storage).isVisible()).toBe(false);
    new LocalParadeMotionPreferenceStore(storage).setVisible(true);
    expect(new LocalParadeMotionPreferenceStore(storage).isVisible()).toBe(true);
  });

  it('表示と走らせるは別々に保存される', () => {
    const storage = new MemoryStorage();
    const store = new LocalParadeMotionPreferenceStore(storage);
    store.setVisible(false);
    expect(store.alwaysRun()).toBe(true);
    store.setAlwaysRun(false);
    store.setVisible(true);
    expect(new LocalParadeMotionPreferenceStore(storage).isVisible()).toBe(true);
    expect(new LocalParadeMotionPreferenceStore(storage).alwaysRun()).toBe(false);
  });

  it('書けなくても警告だけで、この起動の間は選んだ値を使う', () => {
    const warn = vi.fn();
    const store = new LocalParadeMotionPreferenceStore({ getItem: () => null, setItem: () => { throw new Error('full'); } }, { warn });
    store.setAlwaysRun(false);
    expect(store.alwaysRun()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
