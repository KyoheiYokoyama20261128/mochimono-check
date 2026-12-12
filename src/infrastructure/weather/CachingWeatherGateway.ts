import type { GeoPoint, WeatherGateway } from '../../application/advice/WeatherGateway';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';

export interface CachingWeatherOptions {
  clock: Clock;
  /** 取れた予報を、取り直さずにそのまま使う時間。既定 30分 */
  freshMs?: number;
  /** 取り直しに失敗したとき、代わりに使ってよい予報の古さ。既定 3時間 */
  staleMs?: number;
}

interface Entry {
  forecast: DailyForecast;
  storedAtMs: number;
}

/**
 * 取れた天気予報を（メモリに）しばらく覚えておく WeatherGateway（design-advice.md 3.5）。
 * - 同じ地点・日付の取得が同時に呼ばれても、取りに行くのは1回（チェック画面の先読みと準備OKのアドバイスで使い回す）
 * - freshMs 以内に取れた予報は、取り直さずに使う（リストが複数あっても取りに行くのは1回）
 * - 取り直しに失敗したら、staleMs 以内に取れた予報を代わりに使う。それも無ければ失敗をそのまま返す
 * 失敗は覚えない（次に呼ばれたときは取りに行く）
 */
export class CachingWeatherGateway implements WeatherGateway {
  private readonly freshMs: number;
  private readonly staleMs: number;
  private readonly cache = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<DailyForecast>>();

  constructor(
    private readonly inner: WeatherGateway,
    private readonly options: CachingWeatherOptions,
  ) {
    this.freshMs = options.freshMs ?? 30 * 60_000;
    this.staleMs = options.staleMs ?? 3 * 60 * 60_000;
  }

  fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast> {
    const key = `${location.latitude},${location.longitude}|${date.toString()}`;
    const cached = this.usable(key, this.freshMs);
    if (cached !== null) return Promise.resolve(cached);
    const running = this.inflight.get(key);
    if (running) return running;
    const promise = this.inner
      .fetchDaily(location, date)
      .then(
        (forecast) => {
          this.store(key, forecast);
          return forecast;
        },
        (error: unknown) => {
          const stale = this.usable(key, this.staleMs);
          if (stale !== null) return stale;
          throw error;
        },
      )
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  /** maxAgeMs 以内に取れた予報。無ければ null（端末の時刻が戻ったときも使わない） */
  private usable(key: string, maxAgeMs: number): DailyForecast | null {
    const entry = this.cache.get(key);
    if (entry === undefined) return null;
    const age = this.options.clock.now().getTime() - entry.storedAtMs;
    return age >= 0 && age < maxAgeMs ? entry.forecast : null;
  }

  private store(key: string, forecast: DailyForecast): void {
    const now = this.options.clock.now().getTime();
    // 代わりにも使えなくなった古い予報は捨てる
    for (const [k, e] of this.cache) {
      if (now - e.storedAtMs >= this.staleMs) this.cache.delete(k);
    }
    this.cache.set(key, { forecast, storedAtMs: now });
  }
}
