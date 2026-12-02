import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { adviceHeading, infoLine, weatherSummary } from './adviceFormat';

describe('adviceFormat', () => {
  it('見出しは今日／明日を出し分ける', () => {
    expect(adviceHeading(LocalDate.of(2026, 12, 2), 'tomorrow')).toBe('明日 12/2(水) のアドバイス');
    expect(adviceHeading(LocalDate.of(2026, 12, 1), 'today')).toBe('今日 12/1(火) のアドバイス');
  });

  it('天気の要約（降水確率が無ければ出さない）', () => {
    const w = {
      weatherCode: 1,
      tempMax: 12.3,
      tempMin: 4.8,
      precipitationSum: 0,
      precipitationProbabilityMax: 10,
      windSpeedMax: 3,
      morning: null,
      evening: null,
      fetchedAt: '2026-12-01T12:00:00.000Z',
    };
    expect(weatherSummary(w)).toBe('晴れ 最高12℃ 最低5℃ 降水確率10%');
    expect(weatherSummary({ ...w, precipitationProbabilityMax: null })).toBe('晴れ 最高12℃ 最低5℃');
  });

  it('情報の1行', () => {
    expect(infoLine({ heading: '給食', content: 'ごはん' })).toBe('給食：ごはん');
    expect(infoLine({ heading: '', content: '上履きを持ち帰ります' })).toBe('上履きを持ち帰ります');
  });
});
