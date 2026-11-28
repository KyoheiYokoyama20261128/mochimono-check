import { describe, expect, it } from 'vitest';
import { BrowserLifecycle, type LifecycleTargets } from './BrowserLifecycle';

class FakeTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  readonly listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string) {
    for (const l of [...(this.listeners.get(type) ?? [])]) l();
  }
  count(): number {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
}

function setup() {
  const win = new FakeTarget();
  const doc = new FakeTarget();
  let now = 0;
  const lifecycle = new BrowserLifecycle({
    window: win,
    document: doc,
    now: () => now,
  } as unknown as LifecycleTargets);
  return { win, doc, lifecycle, advance: (ms: number) => (now += ms) };
}

describe('BrowserLifecycle', () => {
  it('visible・pageshow・online を通知し、2秒以内の重複は1回にする', () => {
    const { win, doc, lifecycle, advance } = setup();
    let calls = 0;
    lifecycle.onResume(() => (calls += 1));
    doc.fire('visibilitychange');
    win.fire('pageshow');
    expect(calls).toBe(1);
    advance(2000);
    win.fire('online');
    expect(calls).toBe(2);
  });

  it('hidden になったときは通知しない', () => {
    const { doc, lifecycle } = setup();
    let calls = 0;
    lifecycle.onResume(() => (calls += 1));
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    expect(calls).toBe(0);
  });

  it('最後のリスナーを外すとイベントの購読をやめる', () => {
    const { win, doc, lifecycle } = setup();
    const a = lifecycle.onResume(() => {});
    const b = lifecycle.onResume(() => {});
    expect(win.count() + doc.count()).toBe(3);
    a();
    expect(win.count() + doc.count()).toBe(3);
    b();
    expect(win.count() + doc.count()).toBe(0);
  });
});
