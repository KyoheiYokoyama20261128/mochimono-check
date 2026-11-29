import { describe, expect, it } from 'vitest';
import { LocalSoundPreferenceStore, SOUND_ENABLED_KEY } from './LocalSoundPreferenceStore';

class MemoryStorage {
  readonly data = new Map<string, string>();
  failReads = false;
  failWrites = false;
  getItem(key: string) {
    if (this.failReads) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

const silent = { warn: () => {} };

describe('LocalSoundPreferenceStore', () => {
  it('既定は ON（保存されていない）', () => {
    expect(new LocalSoundPreferenceStore(new MemoryStorage(), silent).isEnabled()).toBe(true);
  });

  it('OFF / ON を保存し、作り直しても（再読み込みしても）同じ値を読む', () => {
    const storage = new MemoryStorage();
    const store = new LocalSoundPreferenceStore(storage, silent);
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
    expect(storage.getItem(SOUND_ENABLED_KEY)).toBe('false');
    expect(new LocalSoundPreferenceStore(storage, silent).isEnabled()).toBe(false);
    store.setEnabled(true);
    expect(storage.getItem(SOUND_ENABLED_KEY)).toBe('true');
    expect(new LocalSoundPreferenceStore(storage, silent).isEnabled()).toBe(true);
  });

  it('キーは mochimono-check:sound-enabled', () => {
    expect(SOUND_ENABLED_KEY).toBe('mochimono-check:sound-enabled');
  });

  it.each(['', '0', 'off', 'FALSE', 'null', '{"x":1}', 'true'])('"false" 以外の値 %j は ON', (raw) => {
    const storage = new MemoryStorage();
    storage.setItem(SOUND_ENABLED_KEY, raw);
    expect(new LocalSoundPreferenceStore(storage, silent).isEnabled()).toBe(true);
  });

  it('読めない（例外）ときは ON', () => {
    const storage = new MemoryStorage();
    storage.setItem(SOUND_ENABLED_KEY, 'false');
    storage.failReads = true;
    expect(new LocalSoundPreferenceStore(storage, silent).isEnabled()).toBe(true);
  });

  it('localStorage が無いときは ON で、切り替えはこの起動の間だけ効く', () => {
    const store = new LocalSoundPreferenceStore(null, silent);
    expect(store.isEnabled()).toBe(true);
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
  });

  it('書けないときは警告だけで例外を投げず、この起動の間は選んだ値を使う', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const warnings: unknown[] = [];
    const store = new LocalSoundPreferenceStore(storage, { warn: (...args: unknown[]) => warnings.push(args) });
    expect(() => store.setEnabled(false)).not.toThrow();
    expect(store.isEnabled()).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(storage.data.has(SOUND_ENABLED_KEY)).toBe(false);
  });
});
