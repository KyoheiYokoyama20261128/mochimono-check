import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { UserFacingError } from '../errors';

/** 緯度経度 */
export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/**
 * 天気予報の取得先（実装は OpenMeteoWeatherGateway。design-advice.md 1.2）。
 * 組み立てでは CachingWeatherGateway で包み、取れた予報をしばらく覚えておく（先読み・複数のリストで使い回す。3.5）
 */
export interface WeatherGateway {
  /** location の date の天気。取れなければ WeatherUnavailableError */
  fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast>;
}

/**
 * 天気が取れなかった理由（画面に小さく出し、原因を調べる手がかりにする。応答の中身は含めない。design-advice.md 3.5）。
 * timeout: 制限時間内に届かない / network: 通信できない / http: エラーのステータス / format: 応答の形が想定と違う
 */
export type WeatherFailureReason =
  | { kind: 'timeout' }
  | { kind: 'network' }
  | { kind: 'http'; status: number }
  | { kind: 'format' };

/** 天気を取れなかった（通信できない・応答が不正・期間外）。reason は分かれば理由 */
export class WeatherUnavailableError extends UserFacingError {
  readonly reason: WeatherFailureReason | null;

  constructor(options?: { cause?: unknown; reason?: WeatherFailureReason }) {
    super('天気を取得できませんでした', options?.cause === undefined ? undefined : { cause: options.cause });
    this.reason = options?.reason ?? null;
  }
}
