import { describe, expect, it, vi } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { RuleBasedAdvisor } from '../../domain/advice/RuleBasedAdvisor';
import { entry, forecast } from '../../domain/advice/testHelpers';
import { HolidayTable } from '../../domain/shared/japaneseHolidays';
import { LocalDate } from '../../domain/shared/LocalDate';
import { InMemoryAdviceRepository, InMemoryAdviceSettingsRepository } from '../../infrastructure/repository/InMemoryAdviceRepository';
import { FixedClock } from '../../testing/fakes';
import type { AdviceInfoFilter, AdviceInfoQuery, UpcomingEntry } from './AdviceInfoQuery';
import { AdviceService } from './AdviceService';
import { FallbackAdvisor } from './FallbackAdvisor';
import type { HolidayCalendar } from './HolidayCalendar';
import { WeatherUnavailableError, type WeatherGateway } from './WeatherGateway';

const list = { id: 'list-1', name: '保育園' };
const now = new Date('2026-12-01T21:30:00+09:00'); // 21時 → 明日 12/2(水)

/** 偽の登録情報（upcomingFor を省くと、この先の情報は無し） */
type InfoFake = Pick<AdviceInfoQuery, 'infoFor'> & Partial<Pick<AdviceInfoQuery, 'upcomingFor'>>;

function setup(
  options: { weather?: WeatherGateway['fetchDaily']; info?: InfoFake; settings?: AdviceSettings; clock?: Date; holidays?: HolidayCalendar } = {},
) {
  const repository = new InMemoryAdviceRepository();
  const settings = new InMemoryAdviceSettingsRepository(options.settings);
  const fetchDaily = vi.fn(options.weather ?? (async (_: unknown, date: LocalDate) => forecast({ date })));
  const rule = new RuleBasedAdvisor();
  const adviseSpy = vi.spyOn(rule, 'advise');
  const clock = new FixedClock(options.clock ?? now);
  const service = new AdviceService({
    repository,
    settings,
    info: {
      upcomingFor: async () => [],
      ...(options.info ?? { infoFor: async () => ({ entries: [entry('上履きを持ち帰ります')], notices: [] }) }),
    },
    weather: { fetchDaily },
    advisor: new FallbackAdvisor(null, rule),
    template: AdviceTemplate.of(ADVICE_TEMPLATE),
    clock,
    location: { latitude: 35.65, longitude: 139.54 },
    switchHour: 12,
    regenerationLimit: 3,
    upcomingDays: 7,
    holidays: options.holidays,
  });
  return { service, repository, settings, fetchDaily, adviseSpy, clock };
}

describe('AdviceService.getOrCreate', () => {
  it('明日の天気と情報からルールのアドバイスを作って保存する', async () => {
    const { service, repository } = setup();
    const r = await service.getOrCreate(list);
    if (r.status !== 'ready') throw new Error(r.status);
    expect(r.date.toString()).toBe('2026-12-02');
    expect(r.dayLabel).toBe('tomorrow');
    expect(r.advice.source).toBe('rule');
    expect(r.advice.sections[0]?.text).toContain('明日の情報が1件');
    expect(r.advice.basis.listName).toBe('保育園');
    expect(r.advice.basis.entries[0]?.related).toBe(true);
    expect(r.audienceEmpty).toBe(true);
    expect(repository.advices).toHaveLength(1);
  });

  it('12時前は今日のアドバイス', async () => {
    const { service } = setup({ clock: new Date('2026-12-01T11:59:00+09:00') });
    const r = await service.getOrCreate(list);
    expect(r.status === 'ready' && r.date.toString()).toBe('2026-12-01');
  });

  it('保存済みがあれば天気も advisor も呼ばない', async () => {
    const { service, fetchDaily, adviseSpy } = setup();
    const first = await service.getOrCreate(list);
    const second = await service.getOrCreate(list);
    expect(second).toEqual(first);
    expect(fetchDaily).toHaveBeenCalledTimes(1);
    expect(adviseSpy).toHaveBeenCalledTimes(1);
  });

  it('同時に2回呼んでも生成は1回', async () => {
    const { service, fetchDaily } = setup();
    const [a, b] = await Promise.all([service.getOrCreate(list), service.getOrCreate(list)]);
    expect(a).toBe(b);
    expect(fetchDaily).toHaveBeenCalledTimes(1);
  });

  it('作っている途中の段階を順に知らせる（ルールで作るときは ai: false）', async () => {
    const { service } = setup();
    const phases: string[] = [];
    await service.getOrCreate(list, (p) => phases.push(`${p.phase}:${p.ai}`));
    expect(phases).toEqual(['collecting:false', 'weather:false', 'writing:false', 'saving:false']);
  });

  it('保存済みがあれば確認の段階だけ', async () => {
    const { service } = setup();
    await service.getOrCreate(list);
    const phases: string[] = [];
    await service.getOrCreate(list, (p) => phases.push(p.phase));
    expect(phases).toEqual(['collecting']);
  });

  it('生成中に2回目に呼ぶと、いまの段階からすぐ知らせ、その後も知らせる', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { service } = setup({
      weather: async (_, date) => {
        await gate;
        return forecast({ date });
      },
    });
    const first = service.getOrCreate(list);
    await new Promise((r) => setTimeout(r, 0));
    const phases: string[] = [];
    const second = service.getOrCreate(list, (p) => phases.push(p.phase));
    expect(phases).toEqual(['weather']);
    release();
    expect(await second).toBe(await first);
    expect(phases).toEqual(['weather', 'writing', 'saving']);
  });

  it('リストごとに別のアドバイス', async () => {
    const { service, repository } = setup();
    await service.getOrCreate(list);
    const r = await service.getOrCreate({ id: 'list-2', name: 'スイミング' });
    expect(r.status === 'ready' && r.advice.basis.listName).toBe('スイミング');
    expect(repository.advices).toHaveLength(2);
  });

  it('設定で対象外のリストは disabled（天気も取らない）', async () => {
    const settings = AdviceSettings.defaults().update({ adviceTarget: 'selected', adviceChecklistIds: ['other'] }, null, now);
    const { service, fetchDaily } = setup({ settings });
    expect(await service.getOrCreate(list)).toEqual({ status: 'disabled' });
    expect(fetchDaily).not.toHaveBeenCalled();
  });

  it('天気が取れなければ保存せず、情報だけ返す（次は再挑戦）', async () => {
    let fail = true;
    const { service, repository, fetchDaily } = setup({
      weather: async (_, date) => {
        if (fail) throw new WeatherUnavailableError();
        return forecast({ date });
      },
    });
    const r = await service.getOrCreate(list);
    expect(r.status).toBe('weatherUnavailable');
    expect(r.status === 'weatherUnavailable' && r.entries.map((e) => e.content)).toEqual(['上履きを持ち帰ります']);
    expect(r.status === 'weatherUnavailable' && r.reason).toBeNull();
    expect(repository.advices).toHaveLength(0);
    fail = false;
    expect((await service.getOrCreate(list)).status).toBe('ready');
    expect(fetchDaily).toHaveBeenCalledTimes(2);
  });

  it('天気が取れなかった理由（分かれば）を結果に入れる（画面に小さく出す）', async () => {
    const { service } = setup({
      weather: async () => {
        throw new WeatherUnavailableError({ reason: { kind: 'http', status: 429 } });
      },
    });
    const r = await service.getOrCreate(list);
    expect(r.status === 'weatherUnavailable' && r.reason).toEqual({ kind: 'http', status: 429 });
  });

  it('相手が先に保存していれば、それを表示する', async () => {
    const { service, repository } = setup();
    const other = await setup().service.getOrCreate(list);
    if (other.status !== 'ready') throw new Error();
    const saveIfAbsent = repository.saveIfAbsent.bind(repository);
    vi.spyOn(repository, 'saveIfAbsent').mockImplementation(async (a) => {
      await saveIfAbsent(other.advice);
      return saveIfAbsent(a);
    });
    const r = await service.getOrCreate(list);
    expect(r.status === 'ready' && r.advice).toBe(other.advice);
  });

  describe('お休みの日を飛ばす（Q-A38）', () => {
    const friday = new Date('2026-12-04T20:00:00+09:00'); // 基準は明日 12/5(土)
    /** 指定した日だけ情報がある */
    const infoOn = (...dates: string[]): InfoFake => ({
      infoFor: async (date) => ({ entries: dates.includes(date.toString()) ? [entry(`${date.toString()}の情報`)] : [], notices: [] }),
    });

    it('土日（情報なし）を飛ばして、お休み明けの月曜のアドバイスを作る', async () => {
      const { service, fetchDaily } = setup({ clock: friday, info: infoOn('2026-12-07') });
      const r = await service.getOrCreate(list);
      if (r.status !== 'ready') throw new Error(r.status);
      expect(r.date.toString()).toBe('2026-12-07');
      expect(r.dayLabel).toBe('afterDayOff');
      expect(r.advice.date.toString()).toBe('2026-12-07');
      expect(r.advice.basis.dayLabel).toBe('afterDayOff');
      expect(r.advice.basis.isDayOff).toBe(false);
      expect(r.advice.basis.entries.map((e) => e.content)).toEqual(['2026-12-07の情報']);
      expect(fetchDaily.mock.calls[0]?.[1].toString()).toBe('2026-12-07');
      expect(r.advice.sections[0]?.text).toContain('お休み明けの情報');
    });

    it('祝日も飛ばす（2026-11-21(土)〜23(月・祝) → 24(火)）', async () => {
      const r = await setup({ clock: new Date('2026-11-20T20:00:00+09:00'), info: infoOn() }).service.getOrCreate(list);
      expect(r.status === 'ready' && r.date.toString()).toBe('2026-11-24');
    });

    it('祝日の一覧（Q-A44）があればその年は一覧で判定する。取れない・失敗なら計算', async () => {
      const clock = new Date('2026-11-20T20:00:00+09:00');
      // 一覧に 11/23 が無い（仮）→ 23(月) は普通の日
      const table = HolidayTable.of([LocalDate.of(2026, 1, 1)]);
      const r = await setup({ clock, info: infoOn(), holidays: { load: async () => table } }).service.getOrCreate(list);
      expect(r.status === 'ready' && r.date.toString()).toBe('2026-11-23');
      const none = await setup({ clock, info: infoOn(), holidays: { load: async () => null } }).service.getOrCreate(list);
      expect(none.status === 'ready' && none.date.toString()).toBe('2026-11-24');
      const failing = await setup({ clock, info: infoOn(), holidays: { load: () => Promise.reject(new Error('x')) } }).service.getOrCreate(list);
      expect(failing.status === 'ready' && failing.date.toString()).toBe('2026-11-24');
    });

    it('年末年始も飛ばす（12/28(月)夜 → 12/29〜1/3(日) を飛ばして 1/4(月)。12/28 は普通の日。Q-A39）', async () => {
      const r = await setup({ clock: new Date('2026-12-28T20:00:00+09:00'), info: infoOn() }).service.getOrCreate(list);
      expect(r.status === 'ready' && [r.date.toString(), r.dayLabel]).toEqual(['2027-01-04', 'afterDayOff']);
      const fri = await setup({ clock: new Date('2026-12-25T20:00:00+09:00'), info: infoOn() }).service.getOrCreate(list);
      expect(fri.status === 'ready' && fri.date.toString()).toBe('2026-12-28');
    });

    it('いちばん長い年末年始（2025年: 12/27(土)〜1/4(日) の9日）も上限内で飛ばす', async () => {
      const r = await setup({ clock: new Date('2025-12-26T20:00:00+09:00'), info: infoOn() }).service.getOrCreate(list);
      expect(r.status === 'ready' && r.date.toString()).toBe('2026-01-05');
    });

    it('年末年始の設定がオフなら、年末の平日（12/28(月)）で止まる', async () => {
      const settings = AdviceSettings.defaults().update({ yearEndIsDayOff: false }, null, now);
      const r = await setup({ clock: new Date('2026-12-28T20:00:00+09:00'), info: infoOn(), settings }).service.getOrCreate(list);
      expect(r.status === 'ready' && [r.date.toString(), r.dayLabel]).toEqual(['2026-12-29', 'tomorrow']);
    });

    it('12時前に土曜を開くと、今日（土）を飛ばして月曜', async () => {
      const r = await setup({ clock: new Date('2026-12-05T09:00:00+09:00'), info: infoOn() }).service.getOrCreate(list);
      expect(r.status === 'ready' && [r.date.toString(), r.dayLabel]).toEqual(['2026-12-07', 'afterDayOff']);
    });

    it('土日でも情報があれば（土曜保育など）その日のまま', async () => {
      const r = await setup({ clock: friday, info: infoOn('2026-12-05') }).service.getOrCreate(list);
      expect(r.status === 'ready' && [r.date.toString(), r.dayLabel]).toEqual(['2026-12-05', 'tomorrow']);
    });

    it('リストの設定でオフなら飛ばさず、土日も普通の日', async () => {
      const settings = AdviceSettings.defaults().withWeekendDayOff(list.id, false, null, now);
      const r = await setup({ clock: friday, info: infoOn(), settings }).service.getOrCreate(list);
      if (r.status !== 'ready') throw new Error(r.status);
      expect([r.date.toString(), r.dayLabel, r.advice.basis.isDayOff]).toEqual(['2026-12-05', 'tomorrow', false]);
    });

    it('作り直し・管理画面の一覧も、飛ばした先の日', async () => {
      const { service, repository } = setup({ clock: friday, info: infoOn() });
      await service.getOrCreate(list);
      const again = await service.regenerate(list);
      expect(again.date.toString()).toBe('2026-12-07');
      expect(repository.advices).toHaveLength(1);
      const rows = await service.listForTargets([list, { id: 'list-2', name: 'スイミング' }]);
      expect(rows.map((r) => [r.checklistId, r.date.toString(), r.dayLabel, r.advice?.regenerationCount ?? null])).toEqual([
        ['list-1', '2026-12-07', 'afterDayOff', 1],
        ['list-2', '2026-12-07', 'afterDayOff', null],
      ]);
    });
  });

  it('自分向けの語を情報の絞り込みに渡す', async () => {
    const infoFor = vi.fn(async () => ({ entries: [], notices: [] }));
    const settings = AdviceSettings.defaults().update({ audienceKeywords: ['さくら'] }, null, now);
    const r = await setup({ info: { infoFor }, settings }).service.getOrCreate(list);
    expect(r.status === 'ready' && r.audienceEmpty).toBe(false);
    const filter = (infoFor.mock.calls[0] as unknown[])[1] as AdviceInfoFilter;
    expect(filter.audience.words).toEqual(['さくら']);
    expect(filter.usesSource('any')).toBe(true);
  });

  it('リストごとの設定で、使う語・使う資料を絞る（Q-A29）', async () => {
    const infoFor = vi.fn(async () => ({ entries: [], notices: [] }));
    let settings = AdviceSettings.defaults().update({ audienceKeywords: ['さくら', '幼児'] }, null, now);
    settings = settings.withKeywordUsed('さくら', list.id, false, null, now).withSourceUsed('src-1', list.id, false, null, now);
    await setup({ info: { infoFor }, settings }).service.getOrCreate(list);
    const filter = (infoFor.mock.calls[0] as unknown[])[1] as AdviceInfoFilter;
    expect(filter.audience.words).toEqual(['幼児']);
    expect(filter.usesSource('src-1')).toBe(false);
    expect(filter.usesSource('src-2')).toBe(true);
  });
});

describe('AdviceService: この先1週間の情報（Q-A41）', () => {
  const upcomingEntry = (date: string, content: string): UpcomingEntry => ({ ...entry(content), date: LocalDate.parse(date) });
  const shown = (...ids: string[]) =>
    ids.reduce((s, id) => s.withUpcomingShown(id, true, null, now), AdviceSettings.defaults());

  it('スイッチがオンの資料が無ければ集めない（既定）', async () => {
    const upcomingFor = vi.fn(async () => [upcomingEntry('2026-12-04', '遠足')]);
    const r = await setup({ info: { infoFor: async () => ({ entries: [], notices: [] }), upcomingFor } }).service.getOrCreate(list);
    expect(r.status === 'ready' && r.upcoming).toEqual([]);
    expect(upcomingFor).not.toHaveBeenCalled();
  });

  it('対象日の次の日から7日分を、スイッチがオンでそのリストで使う資料だけで集める', async () => {
    const upcomingFor = vi.fn(async () => [upcomingEntry('2026-12-04', '遠足（お弁当）')]);
    const settings = shown('src-1', 'src-2').withSourceUsed('src-2', list.id, false, null, now)
      .update({ audienceKeywords: ['さくら'] }, null, now);
    const r = await setup({ info: { infoFor: async () => ({ entries: [], notices: [] }), upcomingFor }, settings }).service.getOrCreate(list);
    if (r.status !== 'ready') throw new Error(r.status);
    expect(r.upcoming.map((e) => [e.date.toString(), e.content])).toEqual([['2026-12-04', '遠足（お弁当）']]);
    const [from, to, filter] = upcomingFor.mock.calls[0] as unknown as [LocalDate, LocalDate, AdviceInfoFilter];
    // 対象日は 12/2(水)
    expect([from.toString(), to.toString()]).toEqual(['2026-12-03', '2026-12-09']);
    expect(filter.audience.words).toEqual(['さくら']);
    expect(filter.usesSource('src-1')).toBe(true);
    expect(filter.usesSource('src-2')).toBe(false); // このリストでは使わない
    expect(filter.usesSource('src-3')).toBe(false); // スイッチがオフ
  });

  it('お休みの日を飛ばしたときは、飛ばした先の日の次の日から', async () => {
    const upcomingFor = vi.fn(async () => []);
    const r = await setup({
      clock: new Date('2026-12-04T20:00:00+09:00'), // 基準は 12/5(土) → 12/7(月)
      info: { infoFor: async () => ({ entries: [], notices: [] }), upcomingFor },
      settings: shown('src-1'),
    }).service.getOrCreate(list);
    expect(r.status === 'ready' && r.date.toString()).toBe('2026-12-07');
    const [from, to] = upcomingFor.mock.calls[0] as unknown as [LocalDate, LocalDate];
    expect([from.toString(), to.toString()]).toEqual(['2026-12-08', '2026-12-14']);
  });

  it('アドバイスの材料（basis・advisor）には入れず、保存済みのアドバイスを出すときも集め直す', async () => {
    let upcoming = [upcomingEntry('2026-12-04', '遠足')];
    const upcomingFor = vi.fn(async () => upcoming);
    const { service, adviseSpy } = setup({ info: { infoFor: async () => ({ entries: [], notices: [] }), upcomingFor }, settings: shown('src-1') });
    const first = await service.getOrCreate(list);
    if (first.status !== 'ready') throw new Error(first.status);
    expect(first.advice.basis.entries).toEqual([]);
    const context = adviseSpy.mock.calls[0]?.[0];
    expect(JSON.stringify(context?.toExternalPayload(AdviceTemplate.of(ADVICE_TEMPLATE)))).not.toContain('遠足');
    upcoming = [upcomingEntry('2026-12-05', '餅つき')];
    const second = await service.getOrCreate(list);
    expect(second.status === 'ready' && second.upcoming.map((e) => e.content)).toEqual(['餅つき']);
    expect(second.status === 'ready' && second.advice).toEqual(first.advice);
    expect(adviseSpy).toHaveBeenCalledTimes(1);
  });

  it('天気が取れないときも返す', async () => {
    const upcomingFor = vi.fn(async () => [upcomingEntry('2026-12-04', '遠足')]);
    const r = await setup({
      weather: async () => {
        throw new WeatherUnavailableError();
      },
      info: { infoFor: async () => ({ entries: [], notices: [] }), upcomingFor },
      settings: shown('src-1'),
    }).service.getOrCreate(list);
    expect(r.status === 'weatherUnavailable' && r.upcoming.map((e) => e.content)).toEqual(['遠足']);
  });
});

describe('AdviceService.regenerate', () => {
  it('置き換えて回数を増やし、3回を超えると拒否（advisor を呼ばない）', async () => {
    const { service, adviseSpy } = setup();
    await service.getOrCreate(list);
    for (let i = 1; i <= 3; i++) expect((await service.regenerate(list)).regenerationCount).toBe(i);
    adviseSpy.mockClear();
    await expect(service.regenerate(list)).rejects.toBeInstanceOf(RegenerationLimitError);
    expect(adviseSpy).not.toHaveBeenCalled();
  });

  it('天気が取れなければ WeatherUnavailableError で、保存済みは変えない', async () => {
    let fail = false;
    const { service, repository } = setup({
      weather: async (_, date) => {
        if (fail) throw new WeatherUnavailableError();
        return forecast({ date });
      },
    });
    await service.getOrCreate(list);
    fail = true;
    await expect(service.regenerate(list)).rejects.toBeInstanceOf(WeatherUnavailableError);
    expect(repository.advices[0]?.regenerationCount).toBe(0);
  });

  it('作り直しで天気が取れなかったときも理由を渡す', async () => {
    const { service } = setup({
      weather: async () => {
        throw new WeatherUnavailableError({ reason: { kind: 'timeout' } });
      },
    });
    const error = await service.regenerate(list).catch((e: unknown) => e);
    expect((error as WeatherUnavailableError).reason).toEqual({ kind: 'timeout' });
  });

  it('listForTargets はリストごとの対象日と保存済み（対象外のリストは出さない）', async () => {
    const settings = AdviceSettings.defaults().update({ adviceTarget: 'selected', adviceChecklistIds: [list.id] }, null, now);
    const { service } = setup({ settings });
    await service.getOrCreate(list);
    const rows = await service.listForTargets([list, { id: 'list-2', name: 'スイミング' }]);
    expect(rows.map((r) => [r.checklistId, r.date.toString(), r.dayLabel, r.advice?.checklistId])).toEqual([
      ['list-1', '2026-12-02', 'tomorrow', 'list-1'],
    ]);
  });
});

describe('AdviceService.prefetchWeather（design-advice.md 3.5）', () => {
  it('アドバイスを出すリストで保存済みが無ければ、そのリストの対象日の天気を取る（アドバイスは作らない）', async () => {
    const { service, fetchDaily, adviseSpy, repository } = setup();
    await service.prefetchWeather(list.id);
    expect(fetchDaily).toHaveBeenCalledTimes(1);
    expect(fetchDaily.mock.calls[0]?.[1].toString()).toBe('2026-12-02');
    expect(adviseSpy).not.toHaveBeenCalled();
    expect(repository.advices).toHaveLength(0);
  });

  it('お休みの日を飛ばした対象日の天気を取る（アドバイスと同じ日）', async () => {
    // 金曜の夜 → 明日の土曜はお休みの日（情報なし）なので、月曜の天気
    const { service, fetchDaily } = setup({
      clock: new Date('2026-12-04T21:00:00+09:00'),
      info: { infoFor: async () => ({ entries: [], notices: [] }) },
    });
    await service.prefetchWeather(list.id);
    expect(fetchDaily.mock.calls[0]?.[1].toString()).toBe('2026-12-07');
  });

  it('保存済みのアドバイスがあれば取らない', async () => {
    const { service, fetchDaily } = setup();
    await service.getOrCreate(list);
    fetchDaily.mockClear();
    await service.prefetchWeather(list.id);
    expect(fetchDaily).not.toHaveBeenCalled();
  });

  it('アドバイスを出さないリストでは取らない', async () => {
    const settings = AdviceSettings.defaults().update({ adviceTarget: 'selected', adviceChecklistIds: ['other'] }, null, now);
    const { service, fetchDaily } = setup({ settings });
    await service.prefetchWeather(list.id);
    expect(fetchDaily).not.toHaveBeenCalled();
  });

  it('天気が取れなくても例外にしない', async () => {
    const { service } = setup({
      weather: async () => {
        throw new WeatherUnavailableError({ reason: { kind: 'network' } });
      },
    });
    await expect(service.prefetchWeather(list.id)).resolves.toBeUndefined();
  });
});
