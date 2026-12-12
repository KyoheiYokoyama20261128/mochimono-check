import { isJapaneseHoliday, type HolidayTable } from '../shared/japaneseHolidays';
import { LocalDate } from '../shared/LocalDate';

/** 対象日の呼び方。afterDayOff は今日・明日がお休みの日で、その先の最初の普通の日（Q-A38） */
export type DayLabel = 'today' | 'tomorrow' | 'afterDayOff';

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
 * その日が対象日になる時刻（adviceTargetDate の逆。design.md 5.10・Q21）。前の日の switchHour 時から対象日になる。
 * switchHour が 24 以上（いつも今日が対象日）なら、その日の 0 時。今回だけの持ち物がチェック画面に出はじめる時刻の表示に使う
 */
export function targetDateStartsAt(date: LocalDate, switchHour: number): { date: LocalDate; hour: number } {
  return switchHour >= 24 ? { date, hour: 0 } : { date: date.plusDays(-1), hour: Math.max(0, switchHour) };
}

/**
 * その日が対象日になる時刻（端末ローカル）を日時にしたもの（targetDateStartsAt の Date 版）。
 * チェックリストの準備の区切り（これより前のチェックは前回の準備。design.md 5.16・Q27）に使う
 */
export function targetDateStartTime(date: LocalDate, switchHour: number): Date {
  const start = targetDateStartsAt(date, switchHour);
  return new Date(start.date.year, start.date.month - 1, start.date.day, start.hour);
}

/** どの日をお休みの日とみなすか（リストごと。AdviceSettings.dayOffRuleFor） */
export interface DayOffRule {
  /** 土日・祝日（「土日祝日はお休み」。リストごと。オフならどの日もお休みにしない） */
  weekendAndHolidays: boolean;
  /** 年末年始（12/29〜1/3。世帯で共通。Q-A39）。weekendAndHolidays がオンのリストだけに効く */
  yearEnd: boolean;
}

/** 年末年始（12/29〜1/3）か（Q-A39） */
export function isYearEndHolidays(date: LocalDate): boolean {
  return (date.month === 12 && date.day >= 29) || (date.month === 1 && date.day <= 3);
}

/**
 * お休みの日（Q-A8・Q-A38・Q-A39）。「土日祝日はお休み」がオンのリストで、対象日が土日・祝日（設定がオンなら年末年始も）で、
 * その日の情報が1件も無ければ true。祝日は holidays の一覧がその年を含めば一覧で、無ければ計算で決める（Q-A44）
 */
export function isDayOff(date: LocalDate, entriesCount: number, rule: DayOffRule, holidays: HolidayTable | null = null): boolean {
  if (!rule.weekendAndHolidays || entriesCount > 0) return false;
  return date.isWeekend() || isJapaneseHoliday(date, holidays) || (rule.yearEnd && isYearEndHolidays(date));
}

/** お休みの日を飛ばして先へ進める日数の上限（年末年始と土日がつながっても届く日数。これを超えて続くときは飛ばさない） */
export const MAX_DAYS_OFF_TO_SKIP = 14;

/**
 * お休みの日を飛ばした対象日（Q-A38）。基準の対象日から1日ずつ見て、最初のお休みでない日を返す。
 * 飛ばしたときの呼び方は「お休み明け」。上限まで全部お休みなら基準の日のまま（お休みの日として出す）
 * @param check その日がお休みの日か（その日の情報の件数を調べるため非同期）と、その日に集めたもの
 */
export async function skipDaysOff<T>(
  base: AdviceTarget,
  check: (date: LocalDate) => Promise<{ off: boolean; value: T }>,
): Promise<AdviceTarget & { isDayOff: boolean; value: T }> {
  const first = await check(base.date);
  if (!first.off) return { ...base, isDayOff: false, value: first.value };
  let date = base.date;
  for (let i = 0; i < MAX_DAYS_OFF_TO_SKIP; i++) {
    date = date.plusDays(1);
    const r = await check(date);
    if (!r.off) return { date, dayLabel: 'afterDayOff', isDayOff: false, value: r.value };
  }
  return { ...base, isDayOff: true, value: first.value };
}

/** 「今日」「明日」「お休み明け」 */
export function dayLabelText(label: DayLabel): string {
  return label === 'today' ? '今日' : label === 'tomorrow' ? '明日' : 'お休み明け';
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 曜日の1文字（「水」） */
export function weekdayText(date: LocalDate): string {
  return WEEKDAYS[date.dayOfWeek()] ?? '';
}
