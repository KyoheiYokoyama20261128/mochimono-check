import { LocalDate } from '../../domain/shared/LocalDate';
import { DailyForecast, type PeriodWeather } from '../../domain/weather/DailyForecast';
import { worstWeatherCode } from '../../domain/weather/weatherCode';

export interface HourRange {
  /** 開始の時（含む） */
  from: number;
  /** 終わりの時（含まない） */
  to: number;
}

export interface OpenMeteoMapOptions {
  date: LocalDate;
  morning: HourRange;
  evening: HourRange;
  fetchedAt: Date;
  /** UV 指数・日の入り（別リクエスト。Q-A44）。省略・取れなければ null */
  sun?: SunInfo | null;
}

/** UV 指数（最大）と日の入りの時刻（Q-A44） */
export interface SunInfo {
  uvIndexMax: number | null;
  sunset: string | null;
}

/** Open-Meteo の応答が想定と違う */
export class OpenMeteoFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OpenMeteoFormatError';
  }
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function array(obj: Rec, key: string): unknown[] {
  const v = obj[key];
  if (!Array.isArray(v)) throw new OpenMeteoFormatError(`${key} がありません`);
  return v;
}

function num(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new OpenMeteoFormatError(`${name} がありません`);
  return v;
}

const optionalNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 時間帯の天気（気温は平均、降水は合計、天気は一番悪いもの）。値が1つも無ければ null */
function period(hourly: Rec, date: LocalDate, range: HourRange): PeriodWeather | null {
  const times = array(hourly, 'time');
  const temps = array(hourly, 'temperature_2m');
  const precs = array(hourly, 'precipitation');
  const codes = array(hourly, 'weather_code');
  const prefix = `${date.toString()}T`;
  const t: number[] = [];
  const p: number[] = [];
  const c: number[] = [];
  times.forEach((time, i) => {
    if (typeof time !== 'string' || !time.startsWith(prefix)) return;
    const hour = Number(time.slice(prefix.length, prefix.length + 2));
    if (!(hour >= range.from && hour < range.to)) return;
    const temp = optionalNum(temps[i]);
    const prec = optionalNum(precs[i]);
    const code = optionalNum(codes[i]);
    if (temp === null || prec === null || code === null) return;
    t.push(temp);
    p.push(prec);
    c.push(code);
  });
  const code = worstWeatherCode(c);
  if (t.length === 0 || code === null) return null;
  return {
    temp: round1(t.reduce((a, b) => a + b, 0) / t.length),
    precipitation: round1(p.reduce((a, b) => a + b, 0)),
    weatherCode: code,
  };
}

/**
 * Open-Meteo の Forecast API の応答 → DailyForecast（design-advice.md 3.5）。
 * 降水確率が null・欠けていても失敗にしない。それ以外の必須の値が欠けたら OpenMeteoFormatError
 */
export function mapOpenMeteoResponse(json: unknown, options: OpenMeteoMapOptions): DailyForecast {
  if (!isRec(json) || !isRec(json.daily)) throw new OpenMeteoFormatError('daily がありません');
  const daily = json.daily;
  const index = array(daily, 'time').indexOf(options.date.toString());
  if (index < 0) throw new OpenMeteoFormatError('対象日の予報がありません');
  const at = (key: string) => array(daily, key)[index];
  const hourly = isRec(json.hourly) ? json.hourly : null;
  const safePeriod = (range: HourRange) => {
    if (hourly === null) return null;
    try {
      return period(hourly, options.date, range);
    } catch {
      return null;
    }
  };
  const probability = Array.isArray(daily.precipitation_probability_max)
    ? optionalNum(daily.precipitation_probability_max[index])
    : null;
  return DailyForecast.create({
    date: options.date,
    weatherCode: num(at('weather_code'), 'weather_code'),
    tempMax: num(at('temperature_2m_max'), 'temperature_2m_max'),
    tempMin: num(at('temperature_2m_min'), 'temperature_2m_min'),
    precipitationSum: num(at('precipitation_sum'), 'precipitation_sum'),
    precipitationProbabilityMax: probability,
    windSpeedMax: num(at('wind_speed_10m_max'), 'wind_speed_10m_max'),
    uvIndexMax: options.sun?.uvIndexMax ?? null,
    sunset: options.sun?.sunset ?? null,
    morning: safePeriod(options.morning),
    evening: safePeriod(options.evening),
    fetchedAt: options.fetchedAt,
  });
}

const SUNSET = /^\d{4}-\d{2}-\d{2}T(([01]\d|2[0-3]):[0-5]\d)/;

/**
 * UV 指数・日の入りの応答（daily=uv_index_max,sunset）→ SunInfo（Q-A44）。
 * 形が違う・値が欠けていても失敗にしない（その値を null にする）
 */
export function mapOpenMeteoSun(json: unknown, date: LocalDate): SunInfo {
  const none: SunInfo = { uvIndexMax: null, sunset: null };
  if (!isRec(json) || !isRec(json.daily)) return none;
  const daily = json.daily;
  const times = Array.isArray(daily.time) ? daily.time : [];
  const index = times.indexOf(date.toString());
  if (index < 0) return none;
  const uv = Array.isArray(daily.uv_index_max) ? optionalNum(daily.uv_index_max[index]) : null;
  const rawSunset = Array.isArray(daily.sunset) ? daily.sunset[index] : null;
  const m = typeof rawSunset === 'string' && rawSunset.startsWith(date.toString()) ? SUNSET.exec(rawSunset) : null;
  return { uvIndexMax: uv !== null && uv >= 0 ? round1(uv) : null, sunset: m?.[1] ?? null };
}
