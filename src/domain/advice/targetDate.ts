import { LocalDate } from '../shared/LocalDate';

export type DayLabel = 'today' | 'tomorrow';

export interface AdviceTarget {
  date: LocalDate;
  dayLabel: DayLabel;
}

/**
 * アドバイスの対象日（Q-A7）。端末ローカルの時刻が switchHour 時より前なら今日、以降なら明日。
 * 既定の switchHour は 12（src/config/adviceDefaults.ts から渡す）
 */
export function adviceTargetDate(now: Date, switchHour: number): AdviceTarget {
  const today = LocalDate.fromDate(now);
  return now.getHours() < switchHour ? { date: today, dayLabel: 'today' } : { date: today.plusDays(1), dayLabel: 'tomorrow' };
}

/**
 * お休みの日（Q-A8）。「土日はお休み」がオンのリストで、対象日が土日で、その日の情報が1件も無ければ true。
 * 祝日の一覧は持たない（平日の祝日は普通の日）
 */
export function isDayOff(date: LocalDate, entriesCount: number, weekendIsDayOff: boolean): boolean {
  return weekendIsDayOff && date.isWeekend() && entriesCount === 0;
}

/** 「今日」「明日」 */
export function dayLabelText(label: DayLabel): string {
  return label === 'today' ? '今日' : '明日';
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 曜日の1文字（「水」） */
export function weekdayText(date: LocalDate): string {
  return WEEKDAYS[date.dayOfWeek()] ?? '';
}
