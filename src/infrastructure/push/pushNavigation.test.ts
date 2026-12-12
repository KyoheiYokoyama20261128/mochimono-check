import { describe, expect, it } from 'vitest';
import { PUSH_NAVIGATE_MESSAGE } from '../../../contract/push';
import { listenForPushNavigation, type MessageSourceLike } from './pushNavigation';

function source() {
  const listeners = new Set<(event: { data: unknown }) => void>();
  const s: MessageSourceLike & { emit(data: unknown): void; count(): number } = {
    addEventListener: (_, l) => listeners.add(l),
    removeEventListener: (_, l) => listeners.delete(l),
    emit: (data) => listeners.forEach((l) => l({ data })),
    count: () => listeners.size,
  };
  return s;
}

describe('listenForPushNavigation（design.md 5.17）', () => {
  it('一覧かリストの場所だけを開き、やめたら受け取らない', () => {
    const s = source();
    const paths: string[] = [];
    const stop = listenForPushNavigation((p) => paths.push(p), s);
    s.emit({ type: PUSH_NAVIGATE_MESSAGE, path: '/lists/c0000000-0000-4000-8000-000000000001' });
    s.emit({ type: PUSH_NAVIGATE_MESSAGE, path: '/' });
    s.emit({ type: PUSH_NAVIGATE_MESSAGE, path: '/settings' });
    s.emit({ type: PUSH_NAVIGATE_MESSAGE, path: 'https://example.com/' });
    s.emit({ type: 'other', path: '/' });
    s.emit(null);
    expect(paths).toEqual(['/lists/c0000000-0000-4000-8000-000000000001', '/']);
    stop();
    expect(s.count()).toBe(0);
  });

  it('Service Worker が無ければ何もしない', () => {
    expect(() => listenForPushNavigation(() => {}, null)()).not.toThrow();
  });
});
