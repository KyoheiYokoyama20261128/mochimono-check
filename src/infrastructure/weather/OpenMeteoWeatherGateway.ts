import { WeatherUnavailableError, type GeoPoint, type WeatherGateway } from '../../application/advice/WeatherGateway';
import { DomainError } from '../../domain/checklist/errors';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { mapOpenMeteoResponse, mapOpenMeteoSun, OpenMeteoFormatError, type HourRange, type SunInfo } from './OpenMeteoMapper';

export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export interface OpenMeteoOptions {
  clock: Clock;
  timezone: string;
  morning: HourRange;
  evening: HourRange;
  /** 既定は globalThis.fetch（テストでは偽物を渡す） */
  fetch?: typeof fetch;
  /** 天気本体の制限時間。既定 12000ms */
  timeoutMs?: number;
  /** 天気本体が届いてから UV・日の入りを待つ時間。既定 1500ms（Q-A44） */
  sunGraceMs?: number;
  /** 失敗の種類を残す先（開発者向け）。既定は console */
  logger?: Pick<Console, 'warn'>;
}

/** 天気が取れなかった理由の種類（開発者向けの記録用。応答の中身は含めない） */
export type WeatherFailureKind = 'timeout' | 'network' | 'http' | 'format';

/** 天気本体の HTTP エラー */
class OpenMeteoHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'OpenMeteoHttpError';
  }
}

/** 失敗の種類を決める。aborted は天気本体の制限時間で中止したか */
export function weatherFailureKind(e: unknown, aborted: boolean): { kind: WeatherFailureKind; status?: number } {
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
 * Open-Meteo（JMA モデル。API キー不要）から天気を取る。失敗はすべて WeatherUnavailableError（種類は logger に残す）。
 * UV 指数・日の入りは並行して別に取り、こちらの失敗では天気を失敗にしない（null）。
 * 制限時間は天気本体だけのもの。UV・日の入りは天気本体が届いてから sunGraceMs だけ待ち、間に合わなければ中止する
 */
export class OpenMeteoWeatherGateway implements WeatherGateway {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly sunGraceMs: number;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(private readonly options: OpenMeteoOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.sunGraceMs = options.sunGraceMs ?? 1_500;
    this.logger = options.logger ?? console;
  }

  async fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast> {
    const main = new AbortController();
    const sunController = new AbortController();
    const timer = setTimeout(() => main.abort(), this.timeoutMs);
    const sunPromise = this.fetchSun(location, date, sunController.signal);
    try {
      const res = await this.fetchFn(openMeteoUrl(location, date, this.options.timezone), { signal: main.signal });
      if (!res.ok) throw new OpenMeteoHttpError(res.status);
      const json: unknown = await res.json();
      clearTimeout(timer);
      const sun = await this.waitSun(sunPromise, sunController);
      return mapOpenMeteoResponse(json, {
        date,
        morning: this.options.morning,
        evening: this.options.evening,
        fetchedAt: this.options.clock.now(),
        sun,
      });
    } catch (e) {
      const { kind, status } = weatherFailureKind(e, main.signal.aborted);
      this.logger.warn(`[mochimono-check] 天気を取得できませんでした: ${kind}${status === undefined ? '' : ` ${status}`}`);
      throw new WeatherUnavailableError({ cause: e });
    } finally {
      clearTimeout(timer);
      // 天気本体が失敗したとき・待ちきれなかったときは UV・日の入りも止める
      sunController.abort();
    }
  }

  /** UV・日の入りを sunGraceMs だけ待つ。間に合わなければ中止して null */
  private async waitSun(sunPromise: Promise<SunInfo | null>, controller: AbortController): Promise<SunInfo | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const grace = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, this.sunGraceMs);
    });
    try {
      return await Promise.race([sunPromise, grace]);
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
