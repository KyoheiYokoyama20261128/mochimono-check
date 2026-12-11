import { DomainError } from '../checklist/errors';
import type { LocalDate } from '../shared/LocalDate';
import { classifyWeatherCode, type WeatherKind } from './weatherCode';

/** 時間帯（登園・お迎え）の天気 */
export interface PeriodWeather {
  /** 平均気温（℃） */
  temp: number;
  /** 合計降水量（mm） */
  precipitation: number;
  /** 最も悪い天気の WMO コード */
  weatherCode: number;
}

export interface DailyForecastParams {
  date: LocalDate;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationSum: number;
  /** JMA モデルでは取れないことがあるので null を許す（Q-A5） */
  precipitationProbabilityMax: number | null;
  windSpeedMax: number;
  /** UV 指数（1日の最大）。取れなければ null（Q-A44） */
  uvIndexMax: number | null;
  /** 日の入りの時刻 HH:MM（端末ローカル）。取れなければ null（Q-A44） */
  sunset: string | null;
  morning: PeriodWeather | null;
  evening: PeriodWeather | null;
  fetchedAt: Date;
}

export class InvalidForecastError extends DomainError {}

function finite(name: string, v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InvalidForecastError(`${name} が不正です`);
  return v;
}

function nonNegative(name: string, v: number): number {
  if (finite(name, v) < 0) throw new InvalidForecastError(`${name} が負です`);
  return v;
}

function probability(v: number): number {
  if (nonNegative('precipitationProbabilityMax', v) > 100) throw new InvalidForecastError('降水確率が100を超えています');
  return v;
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

function sunsetTime(v: string | null): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || !HH_MM.test(v)) throw new InvalidForecastError('sunset が不正です');
  return v;
}

function period(name: string, p: PeriodWeather | null): PeriodWeather | null {
  if (p === null) return null;
  return Object.freeze({
    temp: finite(`${name}.temp`, p.temp),
    precipitation: nonNegative(`${name}.precipitation`, p.precipitation),
    weatherCode: finite(`${name}.weatherCode`, p.weatherCode),
  });
}

/** 対象日の天気予報（値オブジェクト。design-advice.md 1.1） */
export class DailyForecast {
  readonly date: LocalDate;
  readonly weatherCode: number;
  readonly tempMax: number;
  readonly tempMin: number;
  readonly precipitationSum: number;
  readonly precipitationProbabilityMax: number | null;
  readonly windSpeedMax: number;
  readonly uvIndexMax: number | null;
  readonly sunset: string | null;
  readonly morning: PeriodWeather | null;
  readonly evening: PeriodWeather | null;
  private readonly fetchedAtMs: number;

  private constructor(p: DailyForecastParams) {
    this.date = p.date;
    this.weatherCode = finite('weatherCode', p.weatherCode);
    this.tempMax = finite('tempMax', p.tempMax);
    this.tempMin = finite('tempMin', p.tempMin);
    this.precipitationSum = nonNegative('precipitationSum', p.precipitationSum);
    this.precipitationProbabilityMax =
      p.precipitationProbabilityMax === null ? null : probability(p.precipitationProbabilityMax);
    this.windSpeedMax = nonNegative('windSpeedMax', p.windSpeedMax);
    this.uvIndexMax = p.uvIndexMax === null ? null : nonNegative('uvIndexMax', p.uvIndexMax);
    this.sunset = sunsetTime(p.sunset);
    this.morning = period('morning', p.morning);
    this.evening = period('evening', p.evening);
    this.fetchedAtMs = p.fetchedAt.getTime();
    if (Number.isNaN(this.fetchedAtMs)) throw new InvalidForecastError('fetchedAt が不正です');
    Object.freeze(this);
  }

  static create(params: DailyForecastParams): DailyForecast {
    return new DailyForecast(params);
  }

  get weather(): WeatherKind {
    return classifyWeatherCode(this.weatherCode);
  }

  get fetchedAt(): Date {
    return new Date(this.fetchedAtMs);
  }
}
