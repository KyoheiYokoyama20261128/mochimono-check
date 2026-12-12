import {
  WeatherUnavailableError,
  type GeoPoint,
  type WeatherFailureReason,
  type WeatherGateway,
} from '../../application/advice/WeatherGateway';
import { DomainError } from '../../domain/checklist/errors';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { sunsetTime } from '../../domain/weather/sunTimes';
import { mapOpenMeteoResponse, mapOpenMeteoUv, OpenMeteoFormatError, type HourRange } from './OpenMeteoMapper';

export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export interface OpenMeteoOptions {
  clock: Clock;
  timezone: string;
  /** timezone の UTC からのずれ（分。日本は 540）。日の入りの計算に使う */
  utcOffsetMinutes: number;
  morning: HourRange;
  evening: HourRange;
  /** 既定は globalThis.fetch（テストでは偽物を渡す） */
  fetch?: typeof fetch;
  /** 天気本体の制限時間。既定 12000ms */
  timeoutMs?: number;
  /** 天気本体が届いてから UV 指数を待つ時間。既定 1500ms（Q-A44） */
  uvGraceMs?: number;
  /** 失敗の種類を残す先（開発者向け）。既定は console */
  logger?: Pick<Console, 'warn'>;
}

/** 天気本体の HTTP エラー */
class OpenMeteoHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'OpenMeteoHttpError';
  }
}

/** 失敗の理由を決める。aborted は天気本体の制限時間で中止したか */
export function weatherFailureReason(e: unknown, aborted: boolean): WeatherFailureReason {
  if (aborted) return { kind: 'timeout' };
  if (e instanceof OpenMeteoHttpError) return { kind: 'http', status: e.status };
  if (e instanceof OpenMeteoFormatError || e instanceof SyntaxError || e instanceof DomainError) return { kind: 'format' };
  return { kind: 'network' };
}

/** 緯度経度は小数2桁に丸めて送る（細かい位置を外に出さない） */
const round2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** 取得する URL（design-advice.md 3.5） */
export function openMeteoUrl(location: GeoPoint, date: LocalDate, timezone: string): string {
  const params = new URLSearchParams({
    latitude: round2(location.latitude),
    longitude: round2(location.longitude),
    models: 'jma_seamless',
    timezone,
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
    hourly: 'temperature_2m,precipitation,weather_code',
    // 既定は km/h。ルール（4章）も空模様も m/s で考える（Q-A33）
    wind_speed_unit: 'ms',
    start_date: date.toString(),
    end_date: date.toString(),
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

/**
 * UV 指数を取る URL（Q-A44）。JMA モデルには UV が無いので、モデルは指定しない（best_match）。
 * 日の入りは通信せずに端末で計算する（sunsetTime）
 */
export function openMeteoUvUrl(location: GeoPoint, date: LocalDate, timezone: string): string {
  const params = new URLSearchParams({
    latitude: round2(location.latitude),
    longitude: round2(location.longitude),
    timezone,
    daily: 'uv_index_max',
    start_date: date.toString(),
    end_date: date.toString(),
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

/**
 * Open-Meteo（JMA モデル。API キー不要）から天気を取る。失敗はすべて WeatherUnavailableError（理由つき。種類は logger にも残す）。
 * 天気本体のリクエストは単独で送る（同時にほかのリクエストを走らせない。弱い回線で天気本体の邪魔をしないため。3.5）。
 * UV 指数は天気本体が届いてから（同じ接続で）別に取り、uvGraceMs だけ待って間に合わなければ中止して null（天気は失敗にしない）。
 * 日の入りは端末で計算する
 */
export class OpenMeteoWeatherGateway implements WeatherGateway {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly uvGraceMs: number;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(private readonly options: OpenMeteoOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.uvGraceMs = options.uvGraceMs ?? 1_500;
    this.logger = options.logger ?? console;
  }

  async fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast> {
    const json = await this.fetchMain(location, date);
    const uvIndexMax = await this.fetchUv(location, date);
    try {
      return mapOpenMeteoResponse(json, {
        date,
        morning: this.options.morning,
        evening: this.options.evening,
        fetchedAt: this.options.clock.now(),
        sun: { uvIndexMax, sunset: sunsetTime(date, location, this.options.utcOffsetMinutes) },
      });
    } catch (e) {
      throw this.failure(e, false);
    }
  }

  /** 天気本体の応答（JSON）。制限時間は timeoutMs */
  private async fetchMain(location: GeoPoint, date: LocalDate): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(openMeteoUrl(location, date, this.options.timezone), { signal: controller.signal });
      if (!res.ok) throw new OpenMeteoHttpError(res.status);
      return (await res.json()) as unknown;
    } catch (e) {
      throw this.failure(e, controller.signal.aborted);
    } finally {
      clearTimeout(timer);
    }
  }

  private failure(e: unknown, aborted: boolean): WeatherUnavailableError {
    const reason = weatherFailureReason(e, aborted);
    this.logger.warn(`[mochimono-check] 天気を取得できませんでした: ${reason.kind}${reason.kind === 'http' ? ` ${reason.status}` : ''}`);
    return new WeatherUnavailableError({ cause: e, reason });
  }

  /** UV 指数。uvGraceMs で中止する。失敗・不正・間に合わなければ null（例外は投げない） */
  private async fetchUv(location: GeoPoint, date: LocalDate): Promise<number | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.uvGraceMs);
    try {
      const res = await this.fetchFn(openMeteoUvUrl(location, date, this.options.timezone), { signal: controller.signal });
      if (!res.ok) return null;
      return mapOpenMeteoUv(await res.json(), date);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
