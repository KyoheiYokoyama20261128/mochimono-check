import { describe, expect, it, vi } from 'vitest';
import { OfflineError } from '../../application/errors';
import { LocalDate } from '../../domain/shared/LocalDate';
import { FakeStampRemoteApi } from '../../testing/FakeStampRemoteApi';
import { CorruptDataError } from '../serialization/errors';
import { stampFromRow, SupabaseStampRepository } from './SupabaseStampRepository';

const day = LocalDate.parse('2026-12-11');
const options = { logger: { warn: vi.fn() }, coalesceMs: 0, closeDelayMs: 0 };

describe('SupabaseStampRepository（design.md 5.15）', () => {
  it('行 → Stamp。形が違えば CorruptDataError', () => {
    expect(stampFromRow({ day: '2026-12-11', stamped_at: '2026-12-10T11:00:00+00:00' })).toEqual({
      day,
      stampedAt: new Date('2026-12-10T11:00:00Z'),
    });
    expect(() => stampFromRow({ day: '2026-12-32', stamped_at: '2026-12-10T11:00:00+00:00' })).toThrow(CorruptDataError);
    expect(() => stampFromRow({ day: '2026-12-11' })).toThrow(CorruptDataError);
    expect(() => stampFromRow(null)).toThrow(CorruptDataError);
  });

  it('押すと世帯の帳面に入り、相手の端末からも読める（同じ日は1つ）', async () => {
    const api = new FakeStampRemoteApi();
    const mine = new SupabaseStampRepository(api, 'hh-1', options);
    const partner = new SupabaseStampRepository(api, 'hh-1', options);
    expect((await mine.addIfAbsent(day)).count).toBe(1);
    await partner.addIfAbsent(day);
    const book = await partner.load();
    expect(book.count).toBe(1);
    expect(book.has(day)).toBe(true);
  });

  it('相手が押したら通知が届く', async () => {
    const api = new FakeStampRemoteApi();
    const mine = new SupabaseStampRepository(api, 'hh-1', options);
    const partner = new SupabaseStampRepository(api, 'hh-1', options);
    const listener = vi.fn();
    mine.subscribe(listener);
    await partner.addIfAbsent(day);
    await vi.waitFor(() => expect(listener).toHaveBeenCalled());
  });

  it('読めない行は読み飛ばす', async () => {
    const api = new FakeStampRemoteApi();
    api.rows.set('x', { day: 'not a date', stamped_at: 'x' });
    api.rows.set('2026-12-11', { day: '2026-12-11', stamped_at: '2026-12-10T11:00:00+00:00' });
    expect((await new SupabaseStampRepository(api, 'hh-1', options).load()).count).toBe(1);
  });

  it('通信できなければ最後に読んだ帳面、一度も読めていなければ OfflineError。押すのは OfflineError', async () => {
    const api = new FakeStampRemoteApi();
    const repo = new SupabaseStampRepository(api, 'hh-1', options);
    await repo.addIfAbsent(day);
    await repo.load();
    api.offline = true;
    expect((await repo.load()).count).toBe(1);
    await expect(new SupabaseStampRepository(api, 'hh-1', options).load()).rejects.toBeInstanceOf(OfflineError);
    await expect(repo.addIfAbsent(day.plusDays(1))).rejects.toBeInstanceOf(OfflineError);
  });
});
