import { ADVICE_SWITCH_HOUR } from '../../src/config/adviceDefaults';
import type { DayLabel } from '../../src/domain/advice/targetDate';
import { LocalDate } from '../../src/domain/shared/LocalDate';

/**
 * 日本時間（design.md 5.17）。Cloudflare Workers は UTC で動くので、端末ローカルの時刻（LocalDate.fromDate・getHours）は使わず、
 * +9時間して UTC の値として読む（日本は夏時間が無い）
 */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface JstTime {
  date: LocalDate;
  hour: number;
  minute: number;
}

export function jstOf(now: Date): JstTime {
  const t = new Date(now.getTime() + JST_OFFSET_MS);
  return { date: LocalDate.of(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()), hour: t.getUTCHours(), minute: t.getUTCMinutes() };
}

/** 対象日（アプリの adviceTargetDate と同じ規則: 12時より前は今日、12時からは明日） */
export function jstTargetDate(now: Date): { date: LocalDate; dayLabel: DayLabel } {
  const { date, hour } = jstOf(now);
  return hour < ADVICE_SWITCH_HOUR ? { date, dayLabel: 'today' } : { date: date.plusDays(1), dayLabel: 'tomorrow' };
}

/** 日本時間のその日の hour 時（の UTC の瞬間） */
export function jstInstant(date: LocalDate, hour: number): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day, hour) - JST_OFFSET_MS);
}
