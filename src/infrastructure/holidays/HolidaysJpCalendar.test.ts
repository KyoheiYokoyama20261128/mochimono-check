import { describe, expect, it, vi } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { FixedClock } from '../../testing/fakes';
import {
  HOLIDAYS_JP_CACHE_KEY,
  HOLIDAYS_JP_ENDPOINT,
  HolidaysJpCalendar,
  parseHolidaysJp,
  type HolidayStorageLike,
} from './HolidaysJpCalendar';

const body = { '2026-01-01': '元日', '2026-11-23': '勤労感謝の日', '2027-01-01': '元日' };
const ok = () => new Response(JSON.stringify(body), { status: 200 });

class MemoryStorage implements HolidayStorageLike {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function setup(fetchImpl: () => Promise<Response>, storage: HolidayStorageLike | null = new MemoryStorage()) {
  const clock = new FixedClock(new Date('2026-12-11T12:00:00Z'));
  const fetchFn = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() => fetchImpl());
  const calendar = new HolidaysJpCalendar({ clock, storage, fetch: fetchFn as unknown as typeof fetch, timeoutMs: 20 });
  return { calendar, fetchFn, clock, storage };
}

describe('parseHolidaysJp', () => {
  it('日付のキーを並べて返す', () => {
    expect(parseHolidaysJp({ '2026-11-23': 'a', '2026-01-01': 'b' })).toEqual(['2026-01-01', '2026-11-23']);
  });
  it.each<[string, unknown]>([
    ['空', {}],
    ['配列', ['2026-01-01']],
    ['null', null],
    ['日付でないキー', { '2026/01/01': '元日' }],
    ['ありえない日付', { '2026-02-30': 'x' }],
    ['名前が文字でない', { '2026-01-01': 1 }],
  ])('%s は null', (_, json) => {
    expect(parseHolidaysJp(json)).toBeNull();
  });
});

describe('HolidaysJpCalendar（fetch は偽物。実際には接続しない）', () => {
  it('一覧を取って HolidayTable にし、キャッシュに保存する', async () => {
    const { calendar, fetchFn, storage } = setup(async () => ok());
    const t = await calendar.load();
    expect(fetchFn.mock.calls[0]?.[0]).toBe(HOLIDAYS_JP_ENDPOINT);
    expect(t?.covers(2026)).toBe(true);
    expect(t?.has(LocalDate.of(2026, 11, 23))).toBe(true);
    expect(t?.has(LocalDate.of(2026, 11, 24))).toBe(false);
    const saved = JSON.parse((storage as MemoryStorage).getItem(HOLIDAYS_JP_CACHE_KEY)!);
    expect(saved).toEqual({ schemaVersion: 1, fetchedAt: '2026-12-11T12:00:00.000Z', dates: ['2026-01-01', '2026-11-23', '2027-01-01'] });
  });

  it('24時間以内はキャッシュを使い、取りに行かない。過ぎたら取り直す', async () => {
    const { calendar, fetchFn, clock } = setup(async () => ok());
    await calendar.load();
    clock.advanceMinutes(23 * 60);
    await calendar.load();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    clock.advanceMinutes(2 * 60);
    await calendar.load();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('アプリを開き直しても（別のインスタンス）、端末のキャッシュを使う', async () => {
    const storage = new MemoryStorage();
    await setup(async () => ok(), storage).calendar.load();
    const second = setup(async () => Promise.reject(new Error('使わない')), storage);
    expect((await second.calendar.load())?.covers(2027)).toBe(true);
    expect(second.fetchFn).not.toHaveBeenCalled();
  });

  it('同時に呼んでも取りに行くのは1回', async () => {
    const { calendar, fetchFn } = setup(async () => ok());
    await Promise.all([calendar.load(), calendar.load()]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['HTTP エラー', async () => new Response('{}', { status: 500 })],
    ['通信エラー', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['JSON でない', async () => new Response('<html>', { status: 200 })],
    ['形が違う', async () => new Response('{}', { status: 200 })],
  ])('%s: キャッシュが無ければ null（計算で判定）', async (_, impl) => {
    expect(await setup(impl).calendar.load()).toBeNull();
  });

  it('取れなければ古いキャッシュを使う', async () => {
    const storage = new MemoryStorage();
    storage.setItem(HOLIDAYS_JP_CACHE_KEY, JSON.stringify({ schemaVersion: 1, fetchedAt: '2026-01-01T00:00:00Z', dates: ['2026-11-23'] }));
    const { calendar, fetchFn } = setup(async () => new Response('{}', { status: 500 }), storage);
    const t = await calendar.load();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(t?.has(LocalDate.of(2026, 11, 23))).toBe(true);
  });

  it.each([
    ['JSON でない', 'x'],
    ['版が違う', JSON.stringify({ schemaVersion: 2, fetchedAt: '2026-12-11T00:00:00Z', dates: ['2026-01-01'] })],
    ['日付が不正', JSON.stringify({ schemaVersion: 1, fetchedAt: '2026-12-11T00:00:00Z', dates: ['x'] })],
    ['取得日時が不正', JSON.stringify({ schemaVersion: 1, fetchedAt: 'x', dates: ['2026-01-01'] })],
  ])('壊れたキャッシュ（%s）は捨てて取り直す', async (_, raw) => {
    const storage = new MemoryStorage();
    storage.setItem(HOLIDAYS_JP_CACHE_KEY, raw);
    const { calendar, fetchFn } = setup(async () => ok(), storage);
    expect((await calendar.load())?.covers(2026)).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('storage が無い・保存に失敗しても、取れた一覧は使う', async () => {
    expect((await setup(async () => ok(), null).calendar.load())?.covers(2026)).toBe(true);
    const throwing: HolidayStorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect((await setup(async () => ok(), throwing).calendar.load())?.covers(2026)).toBe(true);
  });

  it('タイムアウトで中止して null', async () => {
    const fetchFn = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const calendar = new HolidaysJpCalendar({
      clock: new FixedClock(new Date('2026-12-11T12:00:00Z')),
      storage: null,
      fetch: fetchFn as unknown as typeof fetch,
      timeoutMs: 10,
    });
    expect(await calendar.load()).toBeNull();
  });
});
