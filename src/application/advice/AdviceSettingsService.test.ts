import { describe, expect, it } from 'vitest';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { LocalDate } from '../../domain/shared/LocalDate';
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
    await service.setTimetable('a', true);
    await service.setUnusedFolded('b', true);
    const s = await service.load();
    expect([s.usesTimetable('a'), s.usesTimetable('b')]).toEqual([true, false]);
    expect([s.foldsUnused('a'), s.foldsUnused('b')]).toEqual([false, true]);
    expect(s.kidsMode).toBe(true);
    expect(s.isAdviceEnabledFor('a')).toBe(true);
    expect(s.isAdviceEnabledFor('c')).toBe(false);
    expect(s.treatsWeekendAsDayOff('b')).toBe(false);
    expect(s.updatedBy).toBe('m-1');
    expect(s.updatedAt).toEqual(now);
  });

  it('通知するリスト・種類を変える（design.md 5.17）', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const now = new Date('2026-12-12T11:00:00Z');
    const service = new AdviceSettingsService(repo, new FixedClock(now), new FixedCurrentMemberProvider('m-1'));
    await service.setNotificationList('a', true);
    await service.updateNotification({ notReadyAt: '21:00', partnerReady: false });
    const s = await service.load();
    expect(s.notification.notifies('a')).toBe(true);
    expect(s.notification.notifies('b')).toBe(false);
    expect(s.notification.notReadyAt).toBe('21:00');
    expect(s.notification.partnerReady).toBe(false);
    expect(s.updatedBy).toBe('m-1');
    await service.setNotificationList('a', false);
    expect((await service.load()).notification.hasLists).toBe(false);
  });

  it('通知するリストの「準備がまだ」を送る日を変える（design.md 5.17・Q29）', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-13T11:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    await service.setNotificationList('a', true);
    await service.setNotificationDays('a', { weekdays: [0, 6], holidays: true });
    const s = await service.load();
    expect(s.notification.daysFor('a')).toEqual({ weekdays: [0, 6], holidays: true });
    expect(s.updatedBy).toBe('m-1');
  });

  it('お休みの期間を足して消せる（design.md 5.17・Q34）', async () => {
    const service = new AdviceSettingsService(
      new InMemoryAdviceSettingsRepository(),
      new FixedClock(new Date('2026-12-13T11:00:00Z')),
      new FixedCurrentMemberProvider('m-1'),
    );
    const period = { from: LocalDate.of(2026, 12, 25), to: LocalDate.of(2027, 1, 7) };
    await service.setNotificationList('a', true);
    await expect(service.addNotificationBreak('b', period)).rejects.toThrow('通知していないリストです');
    await service.addNotificationBreak('a', period);
    expect((await service.load()).notification.breaksFor('a')).toEqual([period]);
    await service.removeNotificationBreak('a', period);
    expect((await service.load()).notification.breaksFor('a')).toEqual([]);
  });

  it('続けて変えても、前の変更を古い設定で上書きしない（1つずつ読んで保存する）', async () => {
    // 読み込みも保存も時間がかかる保存先（共有モードの通信のように）
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
    class SlowRepository extends InMemoryAdviceSettingsRepository {
      override async load() {
        const s = this.settings;
        await tick();
        return s;
      }
      override async save(settings: AdviceSettings) {
        await tick();
        await super.save(settings);
      }
    }
    const repo = new SlowRepository();
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-12T11:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    await Promise.all([
      service.setNotificationList('a', true),
      service.updateNotification({ partnerReady: false }),
      service.updateNotification({ notReadyAt: '21:00' }),
      service.update({ kidsMode: true }),
    ]);
    const s = await service.load();
    expect(s.notification.notifies('a')).toBe(true);
    expect(s.notification.partnerReady).toBe(false);
    expect(s.notification.notReadyAt).toBe('21:00');
    expect(s.kidsMode).toBe(true);
  });

  it('1つの変更が失敗しても、次の変更は行う', async () => {
    const repo = new InMemoryAdviceSettingsRepository();
    let fail = true;
    const save = repo.save.bind(repo);
    repo.save = async (settings) => {
      if (fail) {
        fail = false;
        throw new Error('保存できません');
      }
      await save(settings);
    };
    const service = new AdviceSettingsService(repo, new FixedClock(new Date('2026-12-12T11:00:00Z')), new FixedCurrentMemberProvider('m-1'));
    const first = service.setNotificationList('a', true);
    const second = service.updateNotification({ upcoming: false });
    await expect(first).rejects.toThrow('保存できません');
    await second;
    const s = await service.load();
    expect(s.notification.notifies('a')).toBe(false);
    expect(s.notification.upcoming).toBe(false);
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
