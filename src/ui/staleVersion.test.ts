import { describe, expect, it, vi } from 'vitest';
import {
  STALE_RELOAD_GUARD_MS,
  STALE_RELOAD_KEY,
  claimStaleReload,
  installStaleVersionReload,
  isReloadingForNewVersion,
  type StaleVersionWindow,
} from './staleVersion';

class MemoryStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const T0 = new Date('2026-12-06T03:22:00Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('claimStaleReload', () => {
  it('初めてなら読み込み直してよく、時刻を記録する', () => {
    const storage = new MemoryStorage();
    expect(claimStaleReload(storage, T0)).toBe(true);
    expect(storage.getItem(STALE_RELOAD_KEY)).toBe(String(T0.getTime()));
  });

  it('直前に読み込み直していたら、もう読み込み直さない（繰り返しを防ぐ）', () => {
    const storage = new MemoryStorage();
    claimStaleReload(storage, T0);
    expect(claimStaleReload(storage, at(STALE_RELOAD_GUARD_MS - 1))).toBe(false);
    expect(storage.getItem(STALE_RELOAD_KEY)).toBe(String(T0.getTime()));
  });

  it('時間がたっていれば、また読み込み直してよい', () => {
    const storage = new MemoryStorage();
    claimStaleReload(storage, T0);
    expect(claimStaleReload(storage, at(STALE_RELOAD_GUARD_MS))).toBe(true);
    expect(storage.getItem(STALE_RELOAD_KEY)).toBe(String(at(STALE_RELOAD_GUARD_MS).getTime()));
  });

  it('記録が先の時刻（端末の時計が戻った）や壊れた値なら、読み込み直してよい', () => {
    const storage = new MemoryStorage();
    storage.setItem(STALE_RELOAD_KEY, String(at(60_000).getTime()));
    expect(claimStaleReload(storage, T0)).toBe(true);
    storage.setItem(STALE_RELOAD_KEY, 'こわれた値');
    expect(claimStaleReload(storage, at(1))).toBe(true);
  });

  it('ストレージが使えなければ、繰り返しを防げないので読み込み直さない', () => {
    expect(claimStaleReload(undefined, T0)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('使えない');
      },
      setItem: () => {},
    };
    expect(claimStaleReload(broken, T0)).toBe(false);
  });
});

function fakeWindow(storage: MemoryStorage | undefined = new MemoryStorage()) {
  const target = new EventTarget();
  const reload = vi.fn();
  const timers: Array<() => void> = [];
  const win: StaleVersionWindow = {
    addEventListener: (type, listener) => target.addEventListener(type, listener),
    sessionStorage: storage,
    location: { reload },
    setTimeout: (handler) => timers.push(handler),
  };
  const preloadError = () => target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  const runTimers = () => timers.splice(0).forEach((handler) => handler());
  return { win, reload, preloadError, runTimers };
}

describe('installStaleVersionReload', () => {
  it('分割ファイルの読み込みに失敗したら、エラーの画面に切り替わったあと（次のタスク）で一度だけ読み込み直す', () => {
    const { win, reload, preloadError, runTimers } = fakeWindow();
    installStaleVersionReload(win, () => T0);
    expect(isReloadingForNewVersion()).toBe(false);

    preloadError();
    expect(isReloadingForNewVersion()).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    preloadError();
    runTimers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('エラーそのものは止めない（Vite が例外を投げ直し、画面がエラーを受け取る）', () => {
    const { win, preloadError } = fakeWindow();
    installStaleVersionReload(win, () => T0);
    expect(preloadError()).toBe(true);
  });

  it('読み込み直した直後にまた失敗したら、読み込み直さずにエラーの画面を出す', () => {
    const storage = new MemoryStorage();
    storage.setItem(STALE_RELOAD_KEY, String(T0.getTime()));
    const { win, reload, preloadError, runTimers } = fakeWindow(storage);
    installStaleVersionReload(win, () => at(3_000));

    preloadError();
    runTimers();
    expect(reload).not.toHaveBeenCalled();
    expect(isReloadingForNewVersion()).toBe(false);
  });

  it('sessionStorage を読むと例外になる環境では読み込み直さない', () => {
    const { win, reload, preloadError, runTimers } = fakeWindow();
    Object.defineProperty(win, 'sessionStorage', {
      get: () => {
        throw new Error('SecurityError');
      },
    });
    installStaleVersionReload(win, () => T0);

    preloadError();
    runTimers();
    expect(reload).not.toHaveBeenCalled();
  });
});
