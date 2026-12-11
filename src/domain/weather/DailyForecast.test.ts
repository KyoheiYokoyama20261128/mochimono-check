import { describe, expect, it } from 'vitest';
import { forecast } from '../advice/testHelpers';
import { InvalidForecastError } from './DailyForecast';

describe('DailyForecast', () => {
  it('天気コードから天気の種類を決める', () => {
    expect(forecast({ weatherCode: 63 }).weather).toBe('rain');
    expect(forecast({ weatherCode: 0 }).weather).toBe('clear');
  });

  it('取得日時はコピーを返す', () => {
    const f = forecast();
    f.fetchedAt.setFullYear(2000);
    expect(f.fetchedAt.toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it.each([
    ['最高が NaN', { tempMax: Number.NaN }],
    ['降水量が負', { precipitationSum: -1 }],
    ['確率が100超', { precipitationProbabilityMax: 101 }],
    ['風速が負', { windSpeedMax: -1 }],
    ['UV 指数が負', { uvIndexMax: -0.1 }],
    ['UV 指数が NaN', { uvIndexMax: Number.NaN }],
    ['日の入りが時刻でない', { sunset: '2026-12-02T16:29' }],
    ['日の入りが 24 時', { sunset: '24:00' }],
    ['取得日時が不正', { fetchedAt: new Date('x') }],
  ])('%s は InvalidForecastError', (_, o) => {
    expect(() => forecast(o)).toThrow(InvalidForecastError);
  });

  it('UV 指数・日の入りは null でもよい（Q-A44）', () => {
    const f = forecast({ uvIndexMax: null, sunset: null });
    expect(f.uvIndexMax).toBeNull();
    expect(f.sunset).toBeNull();
    expect(forecast({ uvIndexMax: 0, sunset: '04:05' }).sunset).toBe('04:05');
  });

  it('降水確率は null でもよい', () => {
    expect(forecast({ precipitationProbabilityMax: null }).precipitationProbabilityMax).toBeNull();
  });
});
