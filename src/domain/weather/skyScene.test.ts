import { describe, expect, it } from 'vitest';
import { skySceneLabel, skySceneOf, windLevel, windLevelLabel } from './skyScene';

const input = (o: Partial<{ weatherCode: number; precipitationSum: number; windSpeedMax: number }> = {}) => ({
  weatherCode: 0,
  precipitationSum: 0,
  windSpeedMax: 1,
  ...o,
});

describe('windLevel', () => {
  it.each([
    [0, 'calm'],
    [1.9, 'calm'],
    [2, 'light'],
    [4.9, 'light'],
    [5, 'moderate'],
    [9.9, 'moderate'],
    [10, 'strong'],
    [25, 'strong'],
    [Number.NaN, 'calm'],
  ] as const)('%d m/s → %s', (speed, level) => {
    expect(windLevel(speed)).toBe(level);
  });

  it('ラベルは日本語', () => {
    expect(windLevelLabel('calm')).toBe('おだやか');
    expect(windLevelLabel('strong')).toBe('強い');
  });
});

describe('skySceneOf', () => {
  it('天気コードから空の種類を決める', () => {
    expect(skySceneOf(input({ weatherCode: 0 })).kind).toBe('clear');
    expect(skySceneOf(input({ weatherCode: 3 })).kind).toBe('cloudy');
    expect(skySceneOf(input({ weatherCode: 63 })).kind).toBe('rain');
    expect(skySceneOf(input({ weatherCode: 73 })).kind).toBe('snow');
    expect(skySceneOf(input({ weatherCode: 95 })).kind).toBe('thunder');
    expect(skySceneOf(input({ weatherCode: 45 })).kind).toBe('fog');
  });

  it('降るものがある天気だけ降り方を決める。10mm 以上は強い', () => {
    expect(skySceneOf(input({ weatherCode: 61, precipitationSum: 2 })).precipitation).toBe('light');
    expect(skySceneOf(input({ weatherCode: 61, precipitationSum: 10 })).precipitation).toBe('heavy');
    expect(skySceneOf(input({ weatherCode: 71, precipitationSum: 12 })).precipitation).toBe('heavy');
    expect(skySceneOf(input({ weatherCode: 51, precipitationSum: 0 })).precipitation).toBe('light');
    // 晴れ・くもりは降水量があっても降らせない（日の代表の天気に合わせる）
    expect(skySceneOf(input({ weatherCode: 2, precipitationSum: 15 })).precipitation).toBe('none');
  });

  it('風の強さと丸めた風速', () => {
    const s = skySceneOf(input({ windSpeedMax: 6.4 }));
    expect(s.wind).toBe('moderate');
    expect(s.windSpeed).toBe(6);
    expect(skySceneOf(input({ windSpeedMax: -1 })).windSpeed).toBe(0);
  });

  it('読み上げ名', () => {
    expect(skySceneLabel(skySceneOf(input({ weatherCode: 61, windSpeedMax: 6.4 })))).toBe('空模様：雨、風はやや強い（6m/s）');
  });
});
