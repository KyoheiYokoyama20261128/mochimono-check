import type { LocalDate } from '../shared/LocalDate';

/** 緯度経度（度。経度は東経が正） */
export interface SunLocation {
  latitude: number;
  longitude: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** その日の 0時（世界時）のユリウス日 */
function julianDay(date: LocalDate): number {
  let { year, month } = date;
  if (month <= 2) {
    year -= 1;
    month += 12;
  }
  const a = Math.floor(year / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + date.day + b - 1524.5;
}

/** 太陽の赤緯（度）と均時差（分）。t は 2000年1月1日12時（世界時）からのユリウス世紀 */
function sunPosition(t: number): { declination: number; equationOfTime: number } {
  const meanLong = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = rad(meanAnomaly);
  const center =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m) * (0.019993 - 0.000101 * t) + Math.sin(3 * m) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const apparentLong = meanLong + center - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos(rad(omega));
  const declination = deg(Math.asin(Math.sin(rad(obliquity)) * Math.sin(rad(apparentLong))));
  const y = Math.tan(rad(obliquity) / 2) ** 2;
  const l0 = rad(meanLong);
  const e = eccentricity;
  const equation =
    y * Math.sin(2 * l0) -
    2 * e * Math.sin(m) +
    4 * e * y * Math.sin(m) * Math.cos(2 * l0) -
    0.5 * y * y * Math.sin(4 * l0) -
    1.25 * e * e * Math.sin(2 * m);
  return { declination, equationOfTime: deg(equation) * 4 };
}

/** その日（世界時の暦日）の日の入りの時刻（0時（世界時）からの分）。太陽の位置は jd で求める。白夜・極夜なら null */
function sunsetUtcMinutes(jd: number, location: SunLocation): number | null {
  const t = (jd - 2451545) / 36525;
  const { declination, equationOfTime } = sunPosition(t);
  const lat = rad(location.latitude);
  const dec = rad(declination);
  // 太陽の上端が地平線に接する（大気の屈折を含めて −0.833°）ときの時角
  const cosHourAngle = Math.cos(rad(90.833)) / (Math.cos(lat) * Math.cos(dec)) - Math.tan(lat) * Math.tan(dec);
  if (!(cosHourAngle >= -1 && cosHourAngle <= 1)) return null;
  const hourAngle = deg(Math.acos(cosHourAngle));
  return 720 - 4 * (location.longitude - hourAngle) - equationOfTime;
}

/**
 * 日の入りの時刻 HH:MM（utcOffsetMinutes の地方時。日本なら 540）。天文計算で求める（NOAA の計算式。誤差は1分ほど）。
 * 通信せずに決まるので、天気の取得とは別に端末で計算する（design-advice.md 3.5）。白夜・極夜なら null
 */
export function sunsetTime(date: LocalDate, location: SunLocation, utcOffsetMinutes: number): string | null {
  const jd = julianDay(date);
  const first = sunsetUtcMinutes(jd, location);
  if (first === null) return null;
  // 求めた時刻の太陽の位置でもう一度計算して精度を上げる
  const refined = sunsetUtcMinutes(jd + first / 1440, location);
  if (refined === null) return null;
  const local = (((Math.round(refined + utcOffsetMinutes) % 1440) + 1440) % 1440);
  return `${String(Math.floor(local / 60)).padStart(2, '0')}:${String(local % 60).padStart(2, '0')}`;
}
