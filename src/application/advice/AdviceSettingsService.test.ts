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
    await service.update({ kidsMode: true });
    const s = await service.load();
    expect(s.kidsMode).toBe(true);
    expect(s.isAdviceEnabledFor('a')).toBe(true);
    expect(s.isAdviceEnabledFor('c')).toBe(false);
    expect(s.treatsWeekendAsDayOff('b')).toBe(false);
    expect(s.updatedBy).toBe('m-1');
    expect(s.updatedAt).toEqual(now);
  });

  it('語・資料をリストごとに使う・使わない。削除した資料の行を消す（Q-A29）', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-01T10:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    await service.update({ audienceKeywords: ['さくら', '幼児'] });
    await service.setKeywordUsed('さくら', 'swim', false);
    await service.setSourceUsed('src-1', 'swim', false);
    let s = await service.load();
    expect(s.audienceFor('swim').words).toEqual(['幼児']);
    expect(s.usesSource('src-1', 'swim')).toBe(false);
    await service.forgetSource('src-1');
    s = await service.load();
    expect(s.usesSource('src-1', 'swim')).toBe(true);
    expect(s.audienceFor('swim').words).toEqual(['幼児']);
  });

  it('資料を「この先1週間の情報」に出す・出さない。削除した資料は一覧からも消す（Q-A41）', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-01T10:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    await service.setUpcomingShown('src-1', true);
    await service.setUpcomingShown('src-2', true);
    await service.setUpcomingShown('src-2', false);
    let s = await service.load();
    expect(s.upcomingSourceIds).toEqual(['src-1']);
    expect(s.updatedBy).toBe('m-1');
    await service.forgetSource('src-1');
    s = await service.load();
    expect(s.upcomingSourceIds).toEqual([]);
  });

  it('誕生日を足す・消す。消すのは名前と日付が同じもので、無ければ保存しない（5.3b・Q-A46）', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-01T10:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    await service.addBirthday({ name: 'さくらちゃん', month: 6, day: 15 });
    await service.addBirthday({ name: 'たろうくん', month: 12, day: 11 });
    let s = await service.load();
    expect(s.birthdays).toEqual([
      { name: 'さくらちゃん', month: 6, day: 15 },
      { name: 'たろうくん', month: 12, day: 11 },
    ]);
    await service.removeBirthday({ name: 'さくらちゃん', month: 6, day: 15 });
    s = await service.load();
    expect(s.birthdays).toEqual([{ name: 'たろうくん', month: 12, day: 11 }]);
    await service.removeBirthday({ name: 'さくらちゃん', month: 6, day: 15 });
    expect(await service.load()).toBe(s);
  });
});
