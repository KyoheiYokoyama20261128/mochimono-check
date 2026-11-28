import { LocalDate } from '../../domain/shared/LocalDate';

/** 「7:30」（時はゼロ埋めしない、分は2桁） */
export function formatTime(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * 日時を「今日 7:30」「昨日 21:10」「11/25 8:00」「2025/11/25 8:00」の形に整える（表示専用）。
 * 今日／昨日は端末ローカルのタイムゾーンの日付で判定する。
 */
export function formatRelativeDateTime(date: Date, now: Date): string {
  const day = LocalDate.fromDate(date);
  const today = LocalDate.fromDate(now);
  const time = formatTime(date);
  const diff = day.daysBetween(today);
  if (diff === 0) return `今日 ${time}`;
  if (diff === 1) return `昨日 ${time}`;
  if (day.year !== today.year) return `${day.year}/${day.month}/${day.day} ${time}`;
  return `${day.month}/${day.day} ${time}`;
}

/** 端末ローカルの日付で、`date` が `now` と同じ日か（最終チェックが今日以外なら目立たせる判定に使う） */
export function isSameLocalDay(date: Date, now: Date): boolean {
  return LocalDate.fromDate(date).equals(LocalDate.fromDate(now));
}
