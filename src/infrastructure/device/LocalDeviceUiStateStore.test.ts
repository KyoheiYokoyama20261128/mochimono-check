import { describe, expect, it, vi } from 'vitest';
import { KIDS_MODE_ACTIVE_KEY, LocalDeviceUiStateStore, SKIP_HINT_DONE_KEY } from './LocalDeviceUiStateStore';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe('LocalDeviceUiStateStore', () => {
  it('既定はどちらもオフ（案内を出す・おとなの表示）', () => {
    const store = new LocalDeviceUiStateStore(new MemoryStorage());
    expect(store.skipHintDone()).toBe(false);
    expect(store.kidsModeActive()).toBe(false);
    expect(new LocalDeviceUiStateStore(null).kidsModeActive()).toBe(false);
  });

  it('保存 → 読み込みで同じになる', () => {
    const storage = new MemoryStorage();
    const store = new LocalDeviceUiStateStore(storage);
    store.markSkipHintDone();
    store.setKidsModeActive(true);
    expect(storage.getItem(SKIP_HINT_DONE_KEY)).toBe('true');
    expect(storage.getItem(KIDS_MODE_ACTIVE_KEY)).toBe('true');
    const again = new LocalDeviceUiStateStore(storage);
    expect(again.skipHintDone()).toBe(true);
    expect(again.kidsModeActive()).toBe(true);
    again.setKidsModeActive(false);
    expect(new LocalDeviceUiStateStore(storage).kidsModeActive()).toBe(false);
  });

  it('"true" 以外の値・読めないときはオフ', () => {
    const storage = new MemoryStorage();
    storage.setItem(KIDS_MODE_ACTIVE_KEY, 'yes');
    expect(new LocalDeviceUiStateStore(storage).kidsModeActive()).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => undefined,
    };
    expect(new LocalDeviceUiStateStore(broken).skipHintDone()).toBe(false);
  });

  it('書けなくても警告だけで、この起動の間は選んだ値を使う', () => {
    const warn = vi.fn();
    const store = new LocalDeviceUiStateStore(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('full');
        },
      },
      { warn },
    );
    store.setKidsModeActive(true);
    expect(store.kidsModeActive()).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });
});
