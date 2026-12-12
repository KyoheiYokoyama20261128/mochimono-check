import { describe, expect, it, vi } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { InMemoryStampRepository } from '../../infrastructure/repository/InMemoryStampRepository';
import { FixedClock } from '../../testing/fakes';
import { StampService } from './StampService';

describe('StampService（design.md 5.15）', () => {
  it('その日のスタンプを押し、すでにあれば保存しない', async () => {
    const repo = new InMemoryStampRepository();
    const now = new Date('2026-12-10T11:00:00Z');
    const service = new StampService(repo, new FixedClock(now));
    const add = vi.spyOn(repo, 'addIfAbsent');
    const day = LocalDate.parse('2026-12-11');
    const book = await service.stamp(day);
    expect(book.count).toBe(1);
    expect(book.stamps[0]!.stampedAt).toEqual(now);
    await service.stamp(day);
    expect(add).toHaveBeenCalledOnce();
    expect((await service.load()).count).toBe(1);
  });
});
