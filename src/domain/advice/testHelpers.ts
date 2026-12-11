// テスト用の材料づくり（*.test.ts からだけ使う）
import { AudienceKeywords } from '../info/AudienceKeywords';
import { LocalDate } from '../shared/LocalDate';
import { DailyForecast, type DailyForecastParams } from '../weather/DailyForecast';
import { AdviceContext, type AdviceContextParams, type AdviceEntry } from './AdviceContext';

export function forecast(overrides: Partial<DailyForecastParams> = {}): DailyForecast {
  return DailyForecast.create({
    date: LocalDate.of(2026, 12, 2),
    weatherCode: 1,
    tempMax: 15,
    tempMin: 10,
    precipitationSum: 0,
    precipitationProbabilityMax: 10,
    windSpeedMax: 3,
    uvIndexMax: 2.5,
    sunset: '16:29',
    morning: { temp: 11, precipitation: 0, weatherCode: 1 },
    evening: { temp: 13, precipitation: 0, weatherCode: 2 },
    fetchedAt: new Date('2026-12-01T12:00:00Z'),
    ...overrides,
  });
}

export function entry(content: string, overrides: Partial<AdviceEntry> = {}): AdviceEntry {
  return { heading: '', targets: [], content, sourceTitle: '12月の園だより', ...overrides };
}

export function context(overrides: Partial<AdviceContextParams> = {}): AdviceContext {
  return AdviceContext.create({
    date: LocalDate.of(2026, 12, 2),
    dayLabel: 'tomorrow',
    listName: '保育園',
    forecast: forecast(),
    entries: [],
    notices: [],
    audience: AudienceKeywords.empty(),
    isDayOff: false,
    ...overrides,
  });
}
