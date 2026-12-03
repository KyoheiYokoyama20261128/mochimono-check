import { describe, expect, it, vi } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { RuleBasedAdvisor } from '../../domain/advice/RuleBasedAdvisor';
import { entry, forecast } from '../../domain/advice/testHelpers';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { InMemoryAdviceRepository, InMemoryAdviceSettingsRepository } from '../../infrastructure/repository/InMemoryAdviceRepository';
import { FixedClock } from '../../testing/fakes';
import type { AdviceInfoFilter, AdviceInfoQuery } from './AdviceInfoQuery';
import { AdviceService } from './AdviceService';
import { FallbackAdvisor } from './FallbackAdvisor';
import { WeatherUnavailableError, type WeatherGateway } from './WeatherGateway';

const list = { id: 'list-1', name: '保育園' };
const now = new Date('2026-12-01T21:30:00+09:00'); // 21時 → 明日 12/2(水)

function setup(options: { weather?: WeatherGateway['fetchDaily']; info?: AdviceInfoQuery; settings?: AdviceSettings; clock?: Date } = {}) {
  const repository = new InMemoryAdviceRepository();
  const settings = new InMemoryAdviceSettingsRepository(options.settings);
  const fetchDaily = vi.fn(options.weather ?? (async (_: unknown, date: LocalDate) => forecast({ date })));
  const rule = new RuleBasedAdvisor();
  const adviseSpy = vi.spyOn(rule, 'advise');
  const clock = new FixedClock(options.clock ?? now);
  const service = new AdviceService({
    repository,
    settings,
    info: options.info ?? { infoFor: async () => ({ entries: [entry('上履きを持ち帰ります')], notices: [] }) },
    weather: { fetchDaily },
    advisor: new FallbackAdvisor(null, rule),
    template: AdviceTemplate.of(ADVICE_TEMPLATE),
    clock,
    location: { latitude: 35.65, longitude: 139.54 },
    switchHour: 12,
    regenerationLimit: 3,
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
    expect(repository.advices).toHaveLength(0);
    fail = false;
    expect((await service.getOrCreate(list)).status).toBe('ready');
    expect(fetchDaily).toHaveBeenCalledTimes(2);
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

  it('土日はお休み（情報なし）。リストの設定でオフなら普通の日', async () => {
    const saturday = new Date('2026-12-04T20:00:00+09:00'); // 明日 12/5(土)
    const noInfo: AdviceInfoQuery = { infoFor: async () => ({ entries: [], notices: [] }) };
    const on = await setup({ clock: saturday, info: noInfo }).service.getOrCreate(list);
    expect(on.status === 'ready' && on.advice.basis.isDayOff).toBe(true);
    const settings = AdviceSettings.defaults().withWeekendDayOff(list.id, false, null, now);
    const off = await setup({ clock: saturday, info: noInfo, settings }).service.getOrCreate(list);
    expect(off.status === 'ready' && off.advice.basis.isDayOff).toBe(false);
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

  it('listForTargetDate は対象日の保存済み', async () => {
    const { service } = setup();
    await service.getOrCreate(list);
    const r = await service.listForTargetDate();
    expect(r.dayLabel).toBe('tomorrow');
    expect(r.advices.map((a) => a.checklistId)).toEqual(['list-1']);
  });
});
