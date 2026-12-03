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
/** 時間帯（登園・お迎え。3時間）の降水量がこれ以上なら「強い降り方」（mm） */
export const HEAVY_PERIOD_PRECIPITATION_MM = 3;

export type PrecipitationIntensity = 'none' | 'light' | 'heavy';

/** 空模様で描くもの */
export interface SkyScene {
  readonly kind: WeatherKind;
  readonly precipitation: PrecipitationIntensity;
  readonly wind: WindLevel;
  /** 表示用に丸めた最大風速（m/s） */
  readonly windSpeed: number;
}

/** 時間帯（登園・お迎え）の天気 */
export interface SkyPeriodInput {
  readonly weatherCode: number;
  /** 時間帯の合計降水量（mm） */
  readonly precipitation: number;
}

/** 空模様の元にする天気（アドバイスの元になった天気の写しと同じ形の一部） */
export interface SkySceneInput {
  readonly weatherCode: number;
  readonly precipitationSum: number;
  /** m/s */
  readonly windSpeedMax: number;
  /** 登園の時間帯の天気（無ければ左右に分けない） */
  readonly morning?: SkyPeriodInput | null;
  /** お迎えの時間帯の天気（無ければ左右に分けない） */
  readonly evening?: SkyPeriodInput | null;
}

/**
 * 空模様の見せ方（Q-A35）。朝と夕方で天気の種類が違う日（晴れのち雨など）は、
 * 左を朝・右を夕方にした2つの空に分ける。それ以外は1日の天気で1つの空
 */
export type SkyView =
  | { readonly split: false; readonly scene: SkyScene }
  | { readonly split: true; readonly morning: SkyScene; readonly evening: SkyScene };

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

function sceneOf(code: number, precipitationMm: number, heavyMm: number, windSpeedMax: number): SkyScene {
  const kind = classifyWeatherCode(code);
  const sum = Number.isFinite(precipitationMm) ? precipitationMm : 0;
  const precipitation: PrecipitationIntensity = !FALLING.has(kind) ? 'none' : sum >= heavyMm ? 'heavy' : 'light';
  const speed = Number.isFinite(windSpeedMax) && windSpeedMax > 0 ? windSpeedMax : 0;
  return Object.freeze({ kind, precipitation, wind: windLevel(speed), windSpeed: Math.round(speed) });
}

/** 1日の天気から空模様を決める（design-advice.md 5.3a） */
export function skySceneOf(w: SkySceneInput): SkyScene {
  return sceneOf(w.weatherCode, w.precipitationSum, HEAVY_PRECIPITATION_MM, w.windSpeedMax);
}

/**
 * 空模様の見せ方を決める（design-advice.md 5.3a、Q-A35）。
 * 登園とお迎えの時間帯の天気がどちらもあり、天気の種類が違えば左右に分ける（風は1日の最大風速で共通）。
 * 種類が同じなら1日の天気で1つの空（昼だけ雨の日も、傘が要るので1日の天気＝雨の空）
 */
export function skyViewOf(w: SkySceneInput): SkyView {
  const { morning, evening } = w;
  if (morning && evening && classifyWeatherCode(morning.weatherCode) !== classifyWeatherCode(evening.weatherCode)) {
    return Object.freeze({
      split: true as const,
      morning: sceneOf(morning.weatherCode, morning.precipitation, HEAVY_PERIOD_PRECIPITATION_MM, w.windSpeedMax),
      evening: sceneOf(evening.weatherCode, evening.precipitation, HEAVY_PERIOD_PRECIPITATION_MM, w.windSpeedMax),
    });
  }
  return Object.freeze({ split: false as const, scene: skySceneOf(w) });
}

const windText = (scene: SkyScene) => `風は${windLevelLabel(scene.wind)}（${scene.windSpeed}m/s）`;

/** 読み上げ名「空模様：雨、風はやや強い（6m/s）」 */
export function skySceneLabel(scene: SkyScene): string {
  return `空模様：${weatherLabel(scene.kind)}、${windText(scene)}`;
}

/** 読み上げ名。分けるときは「空模様：朝は晴れ、夕方は雨、風はそよ風（4m/s）」 */
export function skyViewLabel(view: SkyView): string {
  if (!view.split) return skySceneLabel(view.scene);
  return `空模様：朝は${weatherLabel(view.morning.kind)}、夕方は${weatherLabel(view.evening.kind)}、${windText(view.morning)}`;
}
