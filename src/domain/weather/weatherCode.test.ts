import { describe, expect, it } from 'vitest';
import { classifyWeatherCode, isRainy, weatherLabel, worstWeatherCode } from './weatherCode';

describe('weatherCode', () => {
  it.each([
    [0, 'clear'],
    [1, 'clear'],
    [2, 'cloudy'],
    [3, 'cloudy'],
    [45, 'fog'],
    [51, 'drizzle'],
    [57, 'drizzle'],
    [61, 'rain'],
    [82, 'rain'],
    [71, 'snow'],
    [86, 'snow'],
    [95, 'thunder'],
    [99, 'thunder'],
    [42, 'cloudy'],
  ] as const)('%i → %s', (code, kind) => {
    expect(classifyWeatherCode(code)).toBe(kind);
  });

  it('ラベルは日本語', () => {
    expect(weatherLabel('rain')).toBe('雨');
    expect(weatherLabel('clear')).toBe('晴れ');
  });

  it('最も悪い天気を選ぶ', () => {
    expect(worstWeatherCode([1, 3, 61, 2])).toBe(61);
    expect(worstWeatherCode([61, 95])).toBe(95);
    expect(worstWeatherCode([])).toBeNull();
  });

  it('雨っぽい天気', () => {
    expect(isRainy('drizzle')).toBe(true);
    expect(isRainy('thunder')).toBe(true);
    expect(isRainy('snow')).toBe(false);
  });
});
