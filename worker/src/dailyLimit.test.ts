import { describe, expect, it } from 'vitest';
import { COUNTER_TTL_SECONDS, counterKey, jstDate, parseLimit, tryConsume } from './dailyLimit';
import { FakeCounterStore } from './testing';

describe('dailyLimit', () => {
  it('日付は日本時間で切り替わる', () => {
    expect(jstDate(new Date('2026-12-01T14:59:59Z'))).toBe('2026-12-01');
    expect(jstDate(new Date('2026-12-01T15:00:00Z'))).toBe('2026-12-02');
    expect(counterKey('advice', new Date('2026-12-01T15:00:00Z'))).toBe('count:2026-12-02:advice');
  });

  it('上限まで使え、超えたら false。有効期限は2日', async () => {
    const store = new FakeCounterStore();
    const now = new Date('2026-12-02T00:00:00Z');
    expect(await tryConsume(store, 'extract', 2, now)).toBe(true);
    expect(await tryConsume(store, 'extract', 2, now)).toBe(true);
    expect(await tryConsume(store, 'extract', 2, now)).toBe(false);
    expect(store.values.get('count:2026-12-02:extract')).toBe('2');
    expect(store.ttls.get('count:2026-12-02:extract')).toBe(COUNTER_TTL_SECONDS);
    // 別の端点・翌日は別に数える
    expect(await tryConsume(store, 'advice', 2, now)).toBe(true);
    expect(await tryConsume(store, 'extract', 2, new Date('2026-12-02T15:00:00Z'))).toBe(true);
  });

  it('壊れた値は 0 とみなす。上限の設定が数字でなければ 0（使わせない）', async () => {
    const store = new FakeCounterStore();
    const now = new Date('2026-12-02T00:00:00Z');
    store.values.set(counterKey('advice', now), 'abc');
    expect(await tryConsume(store, 'advice', 1, now)).toBe(true);
    expect(parseLimit('50')).toBe(50);
    expect(parseLimit('')).toBe(0);
    expect(parseLimit('-1')).toBe(0);
    expect(parseLimit(undefined)).toBe(0);
    expect(await tryConsume(new FakeCounterStore(), 'advice', 0, now)).toBe(false);
  });
});
