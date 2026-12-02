import { describe, expect, it } from 'vitest';
import { InMemoryAdviceSettingsRepository } from '../../infrastructure/repository/InMemoryAdviceRepository';
import { FixedClock } from '../../testing/fakes';
import { FixedCurrentMemberProvider } from '../CurrentMemberProvider';
import { AdviceSettingsService } from './AdviceSettingsService';

describe('AdviceSettingsService', () => {
  it('最新を読んで変更し、操作者と日時を記録して保存する', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const now = new Date('2026-12-01T10:00:00Z');
    const service = new AdviceSettingsService(repo, new FixedClock(now), new FixedCurrentMemberProvider('m-1'));
    await service.update({ adviceTarget: 'selected' });
    await service.setAdviceEnabled('a', true);
    await service.setWeekendDayOff('b', false);
    const s = await service.load();
    expect(s.isAdviceEnabledFor('a')).toBe(true);
    expect(s.isAdviceEnabledFor('c')).toBe(false);
    expect(s.treatsWeekendAsDayOff('b')).toBe(false);
    expect(s.updatedBy).toBe('m-1');
    expect(s.updatedAt).toEqual(now);
  });
});
