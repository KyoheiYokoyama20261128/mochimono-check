import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { UserFacingError } from '../errors';

/** 緯度経度 */
export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** 天気予報の取得先（実装は OpenMeteoWeatherGateway。design-advice.md 1.2） */
export interface WeatherGateway {
  /** location の date の天気。取れなければ WeatherUnavailableError */
  fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast>;
}

/** 天気を取れなかった（通信できない・応答が不正・期間外） */
export class WeatherUnavailableError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('天気を取得できませんでした', options);
  }
}
