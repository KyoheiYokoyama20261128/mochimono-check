import type { HolidayTable } from '../../domain/shared/japaneseHolidays';

/**
 * 祝日の一覧の取得先（実装は HolidaysJpCalendar。design-advice.md Q-A44）。
 * 取れなければ null（祝日は計算で判定する）。例外は投げない
 */
export interface HolidayCalendar {
  load(): Promise<HolidayTable | null>;
}
