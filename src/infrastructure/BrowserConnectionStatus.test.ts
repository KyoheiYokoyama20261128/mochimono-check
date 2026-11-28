import { describe, expect, it } from 'vitest';
import type { ConnectionStatus } from '../application/ConnectionStatus';
import { BrowserConnectionStatus, type ConnectionTargets } from './BrowserConnectionStatus';

function setup(onLine: boolean) {
  const nav = { onLine };
  const listeners = new Map<string, Set<() => void>>();
  const win = {
    addEventListener: (type: string, l: () => void) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(l));
    },
    removeEventListener: (type: string, l: () => void) => listeners.get(type)?.delete(l),
  };
  const fire = (type: 'online' | 'offline') => {
    nav.onLine = type === 'online';
    for (const l of [...(listeners.get(type) ?? [])]) l();
  };
  const source = new BrowserConnectionStatus({ navigator: nav, window: win } as unknown as ConnectionTargets);
  return { source, fire, listeners };
}

describe('BrowserConnectionStatus', () => {
  it('navigator.onLine から今の状態を返し、変化を通知する', () => {
    const { source, fire } = setup(true);
    expect(source.getStatus()).toBe('online');
    const seen: ConnectionStatus[] = [];
    const off = source.subscribe((s) => seen.push(s));
    fire('offline');
    fire('offline');
    fire('online');
    expect(seen).toEqual(['offline', 'online']);
    off();
  });

  it('最後のリスナーを外すとイベントの購読をやめる', () => {
    const { source, listeners } = setup(false);
    expect(source.getStatus()).toBe('offline');
    const off = source.subscribe(() => {});
    off();
    expect([...listeners.values()].every((s) => s.size === 0)).toBe(true);
  });
});
