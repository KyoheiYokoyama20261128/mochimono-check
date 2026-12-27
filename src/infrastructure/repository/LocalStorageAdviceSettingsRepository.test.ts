import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { LocalDate } from '../../domain/shared/LocalDate';
import { AdviceMapper } from '../serialization/advice/AdviceMapper';
import { ADVICE_SETTINGS_STORAGE_KEY, LocalStorageAdviceSettingsRepository } from './LocalStorageAdviceSettingsRepository';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const now = new Date('2026-12-01T10:00:00Z');

describe('LocalStorageAdviceSettingsRepository', () => {
  it('何も無ければ既定の設定', async () => {
    expect(await new LocalStorageAdviceSettingsRepository(new MemoryStorage()).load()).toEqual(AdviceSettings.defaults());
  });

  it('保存 → 読み込みで同じになる（ローカルモードでは誰がを記録しない）', async () => {
    const storage = new MemoryStorage();
    const s = AdviceSettings.defaults()
      .update(
        {
          audienceKeywords: ['さくら', '全体'],
          adviceTarget: 'selected',
          adviceChecklistIds: ['a'],
          noDayOffChecklistIds: ['b'],
          useAi: false,
          showParade: false,
          showSky: true,
          yearEndIsDayOff: false,
          kidsMode: true,
        },
        null,
        now,
      )
      .withKeywordUsed('さくら', 'swim', false, null, now)
      .withSourceUsed('src-1', 'swim', false, null, now)
      .withUpcomingShown('src-2', true, null, now)
      .withBirthdayAdded({ name: 'さくらちゃん', month: 6, day: 15 }, null, now)
      .withNotificationList('a', true, null, now)
      .withNotification({ notReadyAt: '21:00', upcoming: false }, null, now)
      .withNotificationDays('a', { weekdays: [0, 6], holidays: true }, null, now)
      .withTimetable('school', true, null, now)
      .withUnusedFolded('school', true, null, now);
    await new LocalStorageAdviceSettingsRepository(storage).save(s);
    expect(await new LocalStorageAdviceSettingsRepository(storage).load()).toEqual(s);
    expect(JSON.parse(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)!)).toEqual({
      schemaVersion: 11,
      audienceKeywords: ['さくら', '全体'],
      adviceTarget: 'selected',
      adviceChecklistIds: ['a'],
      noDayOffChecklistIds: ['b'],
      keywordExclusions: [{ word: 'さくら', checklistIds: ['swim'] }],
      sourceExclusions: [{ sourceId: 'src-1', checklistIds: ['swim'] }],
      useAi: false,
      showParade: false,
      showSky: true,
      yearEndIsDayOff: false,
      upcomingSourceIds: ['src-2'],
      birthdays: [{ name: 'さくらちゃん', month: 6, day: 15 }],
      kidsMode: true,
      notification: {
        checklistIds: ['a'],
        notReady: true,
        notReadyAt: '21:00',
        upcoming: false,
        partnerReady: true,
        days: { a: { weekdays: [0, 6], holidays: true } },
        breaks: {},
      },
      timetableChecklistIds: ['school'],
      foldUnusedChecklistIds: ['school'],
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('v1 は v2 に移行して読む（リストごとの指定は空＝すべてのリストで使う）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        audienceKeywords: ['さくら、幼児'],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        useAi: true,
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.audience.words).toEqual(['さくら', '幼児']);
    expect(s.toSnapshot().keywordExclusions).toEqual([]);
    expect(s.toSnapshot().sourceExclusions).toEqual([]);
    expect(s.audienceFor('any').words).toEqual(['さくら', '幼児']);
    // v1 → v2 → v3: 電車パレード・空模様は出す
    expect(s.showParade).toBe(true);
    expect(s.showSky).toBe(true);
  });

  it('v2 は v3 に移行して読む（電車パレード・空模様は出す。Q-A37）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.showParade).toBe(true);
    expect(s.showSky).toBe(true);
    expect(s.yearEndIsDayOff).toBe(true);
  });

  it('v3 は v4 に移行して読む（年末年始はお休み。Q-A39）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 3,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: false,
        showSky: true,
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.yearEndIsDayOff).toBe(true);
    expect(s.showParade).toBe(false);
    expect(s.upcomingSourceIds).toEqual([]);
  });

  it('v4 は v5 に移行して読む（この先1週間の情報にはどの資料も出さない。Q-A41）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 4,
        audienceKeywords: ['さくら'],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [{ sourceId: 'src-1', checklistIds: ['swim'] }],
        useAi: true,
        showParade: true,
        showSky: true,
        yearEndIsDayOff: false,
        updatedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.upcomingSourceIds).toEqual([]);
    expect(s.showsUpcoming('src-1')).toBe(false);
    expect(s.yearEndIsDayOff).toBe(false);
    expect(s.usesSource('src-1', 'swim')).toBe(false);
  });

  it('v5 で upcomingSourceIds が配列でなければ壊れたとみなし、既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 5,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: true,
        showSky: true,
        yearEndIsDayOff: true,
        upcomingSourceIds: 'src-1',
        updatedAt: null,
      }),
    );
    expect(await new LocalStorageAdviceSettingsRepository(storage).load()).toEqual(AdviceSettings.defaults());
  });

  it('v5 は v6 に移行して読む（誕生日は空。Q-A46）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 5,
        audienceKeywords: ['さくら'],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: false,
        showSky: true,
        yearEndIsDayOff: true,
        upcomingSourceIds: ['src-1'],
        updatedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.birthdays).toEqual([]);
    expect(s.showParade).toBe(false);
    expect(s.upcomingSourceIds).toEqual(['src-1']);
  });

  it('v6 で誕生日が不正（実在しない日）なら壊れたとみなし、既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 6,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: true,
        showSky: true,
        yearEndIsDayOff: true,
        upcomingSourceIds: [],
        birthdays: [{ name: 'さくらちゃん', month: 2, day: 30 }],
        updatedAt: null,
      }),
    );
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('v6 は v7 に移行して読む（子どもモードは使わない。design.md 5.14）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 6,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: true,
        showSky: false,
        yearEndIsDayOff: true,
        upcomingSourceIds: [],
        birthdays: [{ name: 'さくらちゃん', month: 6, day: 15 }],
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.kidsMode).toBe(false);
    expect(s.showSky).toBe(false);
    expect(s.birthdays).toEqual([{ name: 'さくらちゃん', month: 6, day: 15 }]);
  });

  it('v7 で kidsMode が真偽値でなければ壊れたとみなし、既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 7,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: true,
        showSky: true,
        yearEndIsDayOff: true,
        upcomingSourceIds: [],
        birthdays: [],
        kidsMode: 'yes',
        updatedAt: null,
      }),
    );
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('v7 は v8 に移行して読む（どのリストも通知しない。design.md 5.17）', async () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ADVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 7,
        audienceKeywords: [],
        adviceTarget: 'all',
        adviceChecklistIds: [],
        noDayOffChecklistIds: [],
        keywordExclusions: [],
        sourceExclusions: [],
        useAi: true,
        showParade: true,
        showSky: true,
        yearEndIsDayOff: true,
        upcomingSourceIds: [],
        birthdays: [],
        kidsMode: true,
        updatedAt: null,
      }),
    );
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.kidsMode).toBe(true);
    expect(s.notification.toSnapshot()).toEqual({ checklistIds: [], notReady: true, notReadyAt: '20:30', upcoming: true, partnerReady: true, days: {}, breaks: {} });
  });

  it('v9 は v10 に移行して読む（時間割も、たたむのも、どのリストも使わない。design.md 5.18）', async () => {
    const storage = new MemoryStorage();
    const dto = JSON.parse(JSON.stringify(AdviceMapper.settingsToDto(AdviceSettings.defaults().update({ kidsMode: true }, null, now))));
    delete dto.timetableChecklistIds;
    delete dto.foldUnusedChecklistIds;
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ ...dto, schemaVersion: 9 }));
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.kidsMode).toBe(true);
    expect(s.usesTimetable('a')).toBe(false);
    expect(s.foldsUnused('a')).toBe(false);
  });

  it('v8 は v9 に移行して読む（通知する日はすべての日。design.md 5.17・Q29）', async () => {
    const storage = new MemoryStorage();
    const dto = JSON.parse(JSON.stringify(AdviceMapper.settingsToDto(AdviceSettings.defaults().withNotificationList('a', true, null, now))));
    delete dto.notification.days;
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ ...dto, schemaVersion: 8 }));
    const s = await new LocalStorageAdviceSettingsRepository(storage).load();
    expect(s.notification.notifies('a')).toBe(true);
    expect(s.notification.toSnapshot().days).toEqual({});
  });

  it('v10 は v11 に移行して読む（お休みの期間は無し。design.md 5.17・Q34）。v11 は往復で同じになる', async () => {
    const storage = new MemoryStorage();
    const period = { from: LocalDate.of(2027, 7, 21), to: LocalDate.of(2027, 8, 31) };
    const saved = AdviceSettings.defaults().withNotificationList('a', true, null, now).withNotificationBreakAdded('a', period, null, now);
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    await repo.save(saved);
    expect((await repo.load()).notification.breaksFor('a')).toEqual([period]);

    const dto = JSON.parse(JSON.stringify(AdviceMapper.settingsToDto(saved)));
    for (const breaks of [[], { a: {} }, { a: [{ from: '2027-07-21' }] }, { a: [{ from: '2027-08-31', to: '2027-07-21' }] }]) {
      storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ ...dto, notification: { ...dto.notification, breaks } }));
      expect(await repo.load()).toEqual(AdviceSettings.defaults());
    }
    delete dto.notification.breaks;
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ ...dto, schemaVersion: 10 }));
    const old = await repo.load();
    expect(old.notification.notifies('a')).toBe(true);
    expect(old.notification.breaksFor('a')).toEqual([]);
  });

  it('v9 で通知する日の形が違えば壊れたとみなし、既定の設定', async () => {
    const storage = new MemoryStorage();
    const dto = JSON.parse(JSON.stringify(AdviceMapper.settingsToDto(AdviceSettings.defaults().withNotificationList('a', true, null, now))));
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    for (const days of [[], { a: { weekdays: [7], holidays: true } }, { a: { weekdays: '1', holidays: true } }, { a: { weekdays: [1] } }]) {
      dto.notification.days = days;
      storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify(dto));
      expect(await repo.load()).toEqual(AdviceSettings.defaults());
    }
  });

  it('v8 で通知の時刻の形が違えば壊れたとみなし、既定の設定', async () => {
    const storage = new MemoryStorage();
    const dto = JSON.parse(JSON.stringify({ ...AdviceMapper.settingsToDto(AdviceSettings.defaults()) }));
    dto.notification.notReadyAt = '20:15';
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify(dto));
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
    dto.notification.notReadyAt = '21:30';
    dto.notification.checklistIds = 'a';
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify(dto));
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('壊れていれば既定の設定', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, adviceTarget: 'x' }));
    const repo = new LocalStorageAdviceSettingsRepository(storage, { logger: { warn: vi.fn() } });
    expect(await repo.load()).toEqual(AdviceSettings.defaults());
  });

  it('新しい schemaVersion は読まず・上書きしない', async () => {
    const storage = new MemoryStorage();
    storage.setItem(ADVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ schemaVersion: 12 }));
    const repo = new LocalStorageAdviceSettingsRepository(storage);
    await expect(repo.load()).rejects.toBeInstanceOf(NewerDataVersionError);
    await expect(repo.save(AdviceSettings.defaults())).rejects.toBeInstanceOf(NewerDataVersionError);
    expect(storage.getItem(ADVICE_SETTINGS_STORAGE_KEY)).toBe('{"schemaVersion":12}');
  });
});
