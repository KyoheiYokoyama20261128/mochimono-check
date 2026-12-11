import { WeatherUnavailableError, type GeoPoint, type WeatherGateway } from '../../application/advice/WeatherGateway';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { mapOpenMeteoResponse, mapOpenMeteoSun, type HourRange, type SunInfo } from './OpenMeteoMapper';

export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export interface OpenMeteoOptions {
  clock: Clock;
  timezone: string;
  morning: HourRange;
  evening: HourRange;
  /** 既定は globalThis.fetch（テストでは偽物を渡す） */
  fetch?: typeof fetch;
  /** 既定 8000ms */
  timeoutMs?: number;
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
 * UV 指数・日の入りを取る URL（Q-A44）。JMA モデルには UV が無いことがあるので、モデルは指定しない（best_match）
 */
export function openMeteoSunUrl(location: GeoPoint, date: LocalDate, timezone: string): string {
  const params = new URLSearchParams({
    latitude: round2(location.latitude),
    longitude: round2(location.longitude),
    timezone,
    daily: 'uv_index_max,sunset',
    start_date: date.toString(),
    end_date: date.toString(),
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

/**
 * Open-Meteo（JMA モデル。API キー不要）から天気を取る。失敗はすべて WeatherUnavailableError。
 * UV 指数・日の入りは並行して別に取り、こちらの失敗では天気を失敗にしない（null）
 */
export class OpenMeteoWeatherGateway implements WeatherGateway {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: OpenMeteoOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  async fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const sunPromise = this.fetchSun(location, date, controller.signal);
      const res = await this.fetchFn(openMeteoUrl(location, date, this.options.timezone), { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: unknown = await res.json();
      const sun = await sunPromise;
      return mapOpenMeteoResponse(json, {
        date,
        morning: this.options.morning,
        evening: this.options.evening,
        fetchedAt: this.options.clock.now(),
        sun,
      });
    } catch (e) {
      throw new WeatherUnavailableError({ cause: e });
    } finally {
      clearTimeout(timer);
    }
  }

  /** UV 指数・日の入り。失敗・不正なら null（例外は投げない） */
  private async fetchSun(location: GeoPoint, date: LocalDate, signal: AbortSignal): Promise<SunInfo | null> {
    try {
      const res = await this.fetchFn(openMeteoSunUrl(location, date, this.options.timezone), { signal });
      if (!res.ok) return null;
      return mapOpenMeteoSun(await res.json(), date);
    } catch {
      return null;
    }
  }
}
