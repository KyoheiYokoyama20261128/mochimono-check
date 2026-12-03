import { classifyWeatherCode, weatherLabel, type WeatherKind } from './weatherCode';

/** 風の強さの段階（design-advice.md 5.3a、Q-A32） */
export type WindLevel = 'calm' | 'light' | 'moderate' | 'strong';

/** 段階の下限（m/s）。strong はルール C7（風が強い）と同じ 10 */
export const WIND_LEVEL_THRESHOLDS = {
  light: 2,
  moderate: 5,
  strong: 10,
} as const;

/** 日の降水量がこれ以上なら「強い降り方」（mm） */
export const HEAVY_PRECIPITATION_MM = 10;

export type PrecipitationIntensity = 'none' | 'light' | 'heavy';

/** 空模様で描くもの */
export interface SkyScene {
  readonly kind: WeatherKind;
  readonly precipitation: PrecipitationIntensity;
  readonly wind: WindLevel;
  /** 表示用に丸めた最大風速（m/s） */
  readonly windSpeed: number;
}

/** 空模様の元にする天気（アドバイスの元になった天気の写しと同じ形の一部） */
export interface SkySceneInput {
  readonly weatherCode: number;
  readonly precipitationSum: number;
  /** m/s */
  readonly windSpeedMax: number;
}

/** 最大風速（m/s）から風の強さの段階を決める。不正な値は「おだやか」 */
export function windLevel(speed: number): WindLevel {
  if (!Number.isFinite(speed)) return 'calm';
  if (speed >= WIND_LEVEL_THRESHOLDS.strong) return 'strong';
  if (speed >= WIND_LEVEL_THRESHOLDS.moderate) return 'moderate';
  if (speed >= WIND_LEVEL_THRESHOLDS.light) return 'light';
  return 'calm';
}

export function windLevelLabel(level: WindLevel): string {
  switch (level) {
    case 'calm':
      return 'おだやか';
    case 'light':
      return 'そよ風';
    case 'moderate':
      return 'やや強い';
    case 'strong':
      return '強い';
  }
}

const FALLING: ReadonlySet<WeatherKind> = new Set(['drizzle', 'rain', 'snow', 'thunder']);

/** 天気から空模様を決める（design-advice.md 5.3a） */
export function skySceneOf(w: SkySceneInput): SkyScene {
  const kind = classifyWeatherCode(w.weatherCode);
  const sum = Number.isFinite(w.precipitationSum) ? w.precipitationSum : 0;
  const precipitation: PrecipitationIntensity = !FALLING.has(kind)
    ? 'none'
    : sum >= HEAVY_PRECIPITATION_MM
      ? 'heavy'
      : 'light';
  const speed = Number.isFinite(w.windSpeedMax) && w.windSpeedMax > 0 ? w.windSpeedMax : 0;
  return Object.freeze({ kind, precipitation, wind: windLevel(speed), windSpeed: Math.round(speed) });
}

/** 読み上げ名「空模様：雨、風はやや強い（6m/s）」 */
export function skySceneLabel(scene: SkyScene): string {
  return `空模様：${weatherLabel(scene.kind)}、風は${windLevelLabel(scene.wind)}（${scene.windSpeed}m/s）`;
}
