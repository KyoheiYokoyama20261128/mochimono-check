import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineError, RemoteServiceError } from '../../application/errors';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { Advice, basisOf, RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { context, entry } from '../../domain/advice/testHelpers';
import { ChecklistNotFoundError } from '../../domain/checklist/errors';
import { LocalDate } from '../../domain/shared/LocalDate';
import { FakeAdviceRemoteApi } from '../../testing/FakeAdviceRemoteApi';
import { CorruptDataError } from '../serialization/errors';
import { RemoteCallError } from './errors';
import { SupabaseAdviceRepository, SupabaseAdviceRowMapper, SupabaseAdviceSettingsRepository } from './SupabaseAdviceRepository';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);
const d = LocalDate.of(2026, 12, 2);
const quiet = { warn: vi.fn() };

function advice(text = '雨の予報です。', checklistId = 'list-1'): Advice {
  return Advice.create({
    checklistId,
    date: d,
    template,
    texts: { note: text },
    source: 'gemini',
    fallbackReason: null,
    basis: basisOf(context({ entries: [entry('上履き')], notices: [entry('お知らせ')] }), [0]),
    generatedAt: new Date('2026-12-01T12:00:00.000Z'),
  });
}

function setup() {
  const api = new FakeAdviceRemoteApi();
  api.checklistIds.add('list-1');
  const options = { logger: quiet, coalesceMs: 0, closeDelayMs: 0 };
  return {
    api,
    repo: new SupabaseAdviceRepository(api, 'hh-1', options),
    partner: new SupabaseAdviceRepository(api, 'hh-1', options),
    settings: new SupabaseAdviceSettingsRepository(api, 'hh-1', options),
    partnerSettings: new SupabaseAdviceSettingsRepository(api, 'hh-1', options),
  };
}

describe('SupabaseAdviceRowMapper', () => {
  it('行 ⇔ Advice の往復', () => {
    const a = advice();
    const row = { ...SupabaseAdviceRowMapper.toPayload(a), regeneration_count: 0 };
    expect(row.date).toBe('2026-12-02');
    expect(SupabaseAdviceRowMapper.fromRow(JSON.parse(JSON.stringify(row)))).toEqual(a);
  });

  it('UV 指数・日の入りの無い古い行（Q-A45 より前）は null として読む', () => {
    const row = JSON.parse(JSON.stringify({ ...SupabaseAdviceRowMapper.toPayload(advice()), regeneration_count: 0 }));
    expect([row.basis.weather.uvIndexMax, row.basis.weather.sunset]).toEqual([2.5, '16:29']);
    delete row.basis.weather.uvIndexMax;
    delete row.basis.weather.sunset;
    const read = SupabaseAdviceRowMapper.fromRow(row);
    expect([read.basis.weather.uvIndexMax, read.basis.weather.sunset]).toEqual([null, null]);
  });

  it('設定の行 ⇔ AdviceSettings の往復', () => {
    const at = new Date('2026-12-01T10:00:00.000Z');
    const s = AdviceSettings.defaults()
      .update(
        {
          audienceKeywords: ['さくら'],
          adviceTarget: 'selected',
          adviceChecklistIds: ['a'],
          noDayOffChecklistIds: ['b'],
          useAi: false,
          showParade: false,
          showSky: false,
          yearEndIsDayOff: false,
          kidsMode: true,
        },
        'member-1',
        at,
      )
      .withKeywordUsed('さくら', 'swim', false, 'member-1', at)
      .withSourceUsed('src-1', 'swim', false, 'member-1', at)
      .withUpcomingShown('src-2', true, 'member-1', at)
      .withBirthdayAdded({ name: 'さくらちゃん', month: 6, day: 15 }, 'member-1', at)
      .withNotificationList('list-1', true, 'member-1', at)
      .withNotification({ notReady: false, notReadyAt: '19:00', partnerReady: false }, 'member-1', at)
      .withNotificationDays('list-1', { weekdays: [1, 2, 3, 4, 5], holidays: false }, 'member-1', at)
      .withTimetable('school', true, 'member-1', at)
      .withUnusedFolded('school', true, 'member-1', at);
    const payload = SupabaseAdviceRowMapper.settingsToPayload(s);
    expect(payload.notify_days).toEqual({ 'list-1': { weekdays: [1, 2, 3, 4, 5], holidays: false } });
    expect(payload.notify_checklist_ids).toEqual(['list-1']);
    expect(payload.notify_not_ready).toBe(false);
    expect(payload.notify_not_ready_at).toBe('19:00');
    expect(payload.notify_upcoming).toBe(true);
    expect(payload.notify_partner_ready).toBe(false);
    expect(payload.birthdays).toEqual([{ name: 'さくらちゃん', month: 6, day: 15 }]);
    expect(payload.keyword_exclusions).toEqual([{ word: 'さくら', checklist_ids: ['swim'] }]);
    expect(payload.source_exclusions).toEqual([{ source_id: 'src-1', checklist_ids: ['swim'] }]);
    expect(payload.show_parade).toBe(false);
    expect(payload.show_sky).toBe(false);
    expect(payload.year_end_day_off).toBe(false);
    expect(payload.kids_mode).toBe(true);
    expect(payload.timetable_checklist_ids).toEqual(['school']);
    expect(payload.fold_unused_checklist_ids).toEqual(['school']);
    expect(payload.upcoming_source_ids).toEqual(['src-2']);
    const row = { ...payload, updated_by: 'member-1', updated_at: '2026-12-01T10:00:00+00:00' };
    expect(SupabaseAdviceRowMapper.settingsFromRow(row)).toEqual(s);
  });

  it('列を足す前の行（keyword_exclusions などが無い）も読める', () => {
    const row = {
      audience_keywords: ['さくら'],
      advice_target: 'all',
      advice_checklist_ids: [],
      no_day_off_checklist_ids: [],
      use_ai: true,
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).usesSource('x', 'y')).toBe(true);
    // show_parade / show_sky（20261204001100）の前の行は出す
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).showParade).toBe(true);
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).showSky).toBe(true);
    // year_end_day_off（20261205001200）の前の行は年末年始をお休みにする
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).yearEndIsDayOff).toBe(true);
    // upcoming_source_ids（20261211001800）の前の行は、どの資料もこの先1週間の情報に出さない
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).upcomingSourceIds).toEqual([]);
    // birthdays（20261213001900）の前の行は誕生日なし
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).birthdays).toEqual([]);
    // kids_mode（20261214002100）の前の行は子どもモードを使わない
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).kidsMode).toBe(false);
    // notify_*（20261216002300）の前の行は、どのリストも通知しない（種類はオン・20:30）
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).notification).toEqual(AdviceSettings.defaults().notification);
  });

  it('時間割・使わない持ち物をたたむの列（20261227002600）が無い行は、どのリストも使わない（design.md 5.18）', () => {
    const row: Record<string, unknown> = {
      ...SupabaseAdviceRowMapper.settingsToPayload(AdviceSettings.defaults()),
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    delete row.timetable_checklist_ids;
    delete row.fold_unused_checklist_ids;
    const s = SupabaseAdviceRowMapper.settingsFromRow(row);
    expect([s.timetableChecklistIds, s.foldUnusedChecklistIds]).toEqual([[], []]);
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, timetable_checklist_ids: 'a' })).toThrow(CorruptDataError);
  });

  it('通知の時刻の形が違えば壊れたデータ（design.md 5.17）', () => {
    const row = {
      ...SupabaseAdviceRowMapper.settingsToPayload(AdviceSettings.defaults()),
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_not_ready_at: '20:15' })).toThrow(CorruptDataError);
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_not_ready_at: 2030 })).toThrow(CorruptDataError);
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_checklist_ids: 'a' })).toThrow(CorruptDataError);
  });

  it('通知する日（notify_days。Q29）の形が違えば壊れたデータ', () => {
    const at = new Date('2026-12-01T10:00:00.000Z');
    const row = {
      ...SupabaseAdviceRowMapper.settingsToPayload(AdviceSettings.defaults().withNotificationList('list-1', true, null, at)),
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    expect(SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_days: { 'list-1': { weekdays: [0, 6], holidays: true } } }).notification.daysFor('list-1')).toEqual({
      weekdays: [0, 6],
      holidays: true,
    });
    for (const notify_days of [[], 'x', { 'list-1': { weekdays: [8], holidays: true } }, { 'list-1': { weekdays: [1], holidays: 1 } }]) {
      expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_days })).toThrow(CorruptDataError);
    }
  });

  it('お休みの期間（notify_breaks。Q34）を往復でき、列（20261227002700）が無い行は無し。形が違えば壊れたデータ', () => {
    const at = new Date('2026-12-01T10:00:00.000Z');
    const period = { from: LocalDate.of(2027, 7, 21), to: LocalDate.of(2027, 8, 31) };
    const settings = AdviceSettings.defaults().withNotificationList('list-1', true, null, at).withNotificationBreakAdded('list-1', period, null, at);
    const payload = SupabaseAdviceRowMapper.settingsToPayload(settings);
    expect(payload.notify_breaks).toEqual({ 'list-1': [{ from: '2027-07-21', to: '2027-08-31' }] });
    const row: Record<string, unknown> = { ...payload, updated_by: null, updated_at: '2026-12-01T10:00:00+00:00' };
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).notification.breaksFor('list-1')).toEqual([period]);
    for (const notify_breaks of [[], 'x', { 'list-1': [1] }, { 'list-1': [{ from: '2027-07-21', to: '2027-02-30' }] }]) {
      expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...row, notify_breaks })).toThrow(CorruptDataError);
    }
    delete row.notify_breaks;
    expect(SupabaseAdviceRowMapper.settingsFromRow(row).notification.breaksFor('list-1')).toEqual([]);
  });

  it('birthdays の形が違えば壊れたデータ', () => {
    const base = {
      audience_keywords: [],
      advice_target: 'all',
      advice_checklist_ids: [],
      no_day_off_checklist_ids: [],
      use_ai: true,
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...base, birthdays: {} })).toThrow(CorruptDataError);
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...base, birthdays: [{ name: 'a', month: '6', day: 1 }] })).toThrow(
      CorruptDataError,
    );
    expect(() => SupabaseAdviceRowMapper.settingsFromRow({ ...base, birthdays: [{ name: 'a', month: 4, day: 31 }] })).toThrow(
      CorruptDataError,
    );
  });

  it('upcoming_source_ids が配列でなければ壊れたデータ', () => {
    const row = {
      audience_keywords: [],
      advice_target: 'all',
      advice_checklist_ids: [],
      no_day_off_checklist_ids: [],
      use_ai: true,
      upcoming_source_ids: 'src-1',
      updated_by: null,
      updated_at: '2026-12-01T10:00:00+00:00',
    };
    expect(() => SupabaseAdviceRowMapper.settingsFromRow(row)).toThrow(CorruptDataError);
  });
});

describe('SupabaseAdviceRepository（偽のサーバー。実際の Supabase には接続しない）', () => {
  it('夫婦の2台で、先に保存した方のアドバイスがそろう', async () => {
    const { repo, partner } = setup();
    await repo.saveIfAbsent(advice('ママの端末'));
    const second = await partner.saveIfAbsent(advice('パパの端末'));
    expect(second.sections[0]?.text).toBe('ママの端末');
    expect((await partner.find('list-1', d))?.sections[0]?.text).toBe('ママの端末');
    expect(await repo.findByDate(d)).toHaveLength(1);
  });

  it('作り直しは回数を増やし、上限は RegenerationLimitError', async () => {
    const { repo } = setup();
    await repo.saveIfAbsent(advice());
    for (let i = 1; i <= 3; i++) expect((await repo.replace(advice(`r${i}`), 3)).regenerationCount).toBe(i);
    await expect(repo.replace(advice('r4'), 3)).rejects.toBeInstanceOf(RegenerationLimitError);
  });

  it('消されたリストへの保存は ChecklistNotFoundError', async () => {
    const { repo } = setup();
    await expect(repo.saveIfAbsent(advice('x', 'gone'))).rejects.toBeInstanceOf(ChecklistNotFoundError);
  });

  it('通信できなければ OfflineError、それ以外は RemoteServiceError', async () => {
    const { api, repo } = setup();
    api.offline = true;
    await expect(repo.find('list-1', d)).rejects.toBeInstanceOf(OfflineError);
    await expect(repo.saveIfAbsent(advice())).rejects.toBeInstanceOf(OfflineError);
    api.offline = false;
    vi.spyOn(api, 'fetchAdvicesByDate').mockRejectedValueOnce(new RemoteCallError('server', '42501', 'denied', 403));
    await expect(repo.findByDate(d)).rejects.toBeInstanceOf(RemoteServiceError);
  });

  it('読めない行は読み飛ばす', async () => {
    const { api, repo } = setup();
    await repo.saveIfAbsent(advice());
    api.advices.set('broken|2026-12-02', { ...[...api.advices.values()][0]!, checklist_id: 'broken', sections: 'x' });
    expect(await repo.findByDate(d)).toHaveLength(1);
  });

  describe('通知', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('自分の保存・相手の変更・再接続で通知し、解除でチャンネルを閉じる', async () => {
      const { api, repo } = setup();
      const listener = vi.fn();
      const off = repo.subscribe(listener);
      await repo.saveIfAbsent(advice());
      expect(listener).toHaveBeenCalledTimes(1);
      api.emit('advice');
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(2);
      api.emit('advice', 'disconnected');
      api.emit('advice', 'subscribed');
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(3);
      off();
      expect(api.channels).toHaveLength(0);
    });
  });
});

describe('SupabaseAdviceSettingsRepository', () => {
  it('保存されていなければ既定、夫婦で同じ設定', async () => {
    const { settings, partnerSettings } = setup();
    expect(await settings.load()).toEqual(AdviceSettings.defaults());
    await settings.save(AdviceSettings.defaults().update({ audienceKeywords: ['さくら'] }, 'member-1', new Date()));
    const read = await partnerSettings.load();
    expect(read.audience.words).toEqual(['さくら']);
    expect(read.updatedBy).toBe('member-1');
  });

  it('通信できなければ最後に読んだ設定、一度も読めていなければ OfflineError', async () => {
    const { api, settings, partnerSettings } = setup();
    await settings.load();
    api.offline = true;
    expect(await settings.load()).toEqual(AdviceSettings.defaults());
    await expect(partnerSettings.load()).rejects.toBeInstanceOf(OfflineError);
    await expect(settings.save(AdviceSettings.defaults())).rejects.toBeInstanceOf(OfflineError);
  });
});
