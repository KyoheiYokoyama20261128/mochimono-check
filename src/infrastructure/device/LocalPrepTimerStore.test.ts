import { describe, expect, it, vi } from 'vitest';
import { PrepTimer } from '../../domain/timer/PrepTimer';
import { LocalPrepTimerStore, PREP_TIMER_KEY } from './LocalPrepTimerStore';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const timer = PrepTimer.start('list-1', 10, new Date('2026-12-10T22:30:00Z'));

describe('LocalPrepTimerStore（design.md 5.19）', () => {
  it('はじめは無し。保存 → 読み込みで同じになり、消しても前に選んだ時間は残る', () => {
    const storage = new MemoryStorage();
    const store = new LocalPrepTimerStore(storage);
    expect([store.current(), store.lastMinutes()]).toEqual([null, null]);
    store.start(timer);
    const again = new LocalPrepTimerStore(storage);
    expect(again.current()).toEqual(timer);
    expect(again.lastMinutes()).toBe(10);
    again.clear();
    const cleared = new LocalPrepTimerStore(storage);
    expect([cleared.current(), cleared.lastMinutes()]).toEqual([null, 10]);
  });

  it('壊れた値・知らない版は無しとして扱う', () => {
    const storage = new MemoryStorage();
    const read = (value: unknown) => {
      storage.setItem(PREP_TIMER_KEY, typeof value === 'string' ? value : JSON.stringify(value));
      const store = new LocalPrepTimerStore(storage);
      return [store.current(), store.lastMinutes()];
    };
    const ok = { checklistId: 'a', startedAt: '2026-12-10T22:30:00.000Z', minutes: 5 };
    expect(read({ schemaVersion: 1, timer: ok, lastMinutes: 5 })[0]).not.toBeNull();
    for (const broken of ['{', 'null', { schemaVersion: 2, timer: ok, lastMinutes: 5 }]) expect(read(broken)).toEqual([null, null]);
    for (const t of ['x', { ...ok, checklistId: '' }, { ...ok, startedAt: 'x' }, { ...ok, minutes: 7 }]) {
      expect(read({ schemaVersion: 1, timer: t, lastMinutes: 5 })).toEqual([null, 5]);
    }
  });

  it('読み書きできなくても、この起動の間は覚える', () => {
    const warn = vi.fn();
    const denied = () => {
      throw new Error('denied');
    };
    const store = new LocalPrepTimerStore({ getItem: denied, setItem: denied }, { warn });
    store.start(timer);
    expect(store.current()).toEqual(timer);
    expect(warn).toHaveBeenCalledOnce();
    expect(new LocalPrepTimerStore(null).current()).toBeNull();
  });
});
