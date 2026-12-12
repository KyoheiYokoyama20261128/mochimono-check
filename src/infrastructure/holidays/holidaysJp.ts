import { LocalDate } from '../../domain/shared/LocalDate';

// holidays-jp の応答の読み方（ブラウザに依存しない。中継サーバーからも読む。design.md 5.17）

/** holidays-jp の祝日の一覧（前年〜翌年。キー不要・CORS 可。design-advice.md Q-A44） */
export const HOLIDAYS_JP_ENDPOINT = 'https://holidays-jp.github.io/api/v1/date.json';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 日付の文字列（YYYY-MM-DD）の並び → LocalDate の並び。どれかが不正なら null */
export function parseDates(dates: readonly string[]): LocalDate[] | null {
  try {
    return dates.map((d) => {
      if (!DATE.test(d)) throw new Error(d);
      return LocalDate.parse(d);
    });
  } catch {
    return null;
  }
}

/** holidays-jp の応答（{"2026-01-01":"元日", ...}）→ 日付の並び。不正・空なら null */
export function parseHolidaysJp(json: unknown): string[] | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const entries = Object.entries(json as Record<string, unknown>);
  if (entries.length === 0 || !entries.every(([k, v]) => DATE.test(k) && typeof v === 'string')) return null;
  const dates = entries.map(([k]) => k).sort();
  return parseDates(dates) === null ? null : dates;
}
