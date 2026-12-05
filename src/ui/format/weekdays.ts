import { adviceTargetDate, dayLabelText, type AdviceTarget, type DayLabel } from '../../domain/advice/targetDate';
import type { Item, Weekday } from '../../domain/checklist/Item';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { ADVICE_SWITCH_HOUR } from '../../config/adviceDefaults';
import { shortDateText } from './infoFormat';

// 曜日ごとの持ち物（design.md 5.9）・今回だけの持ち物（5.10）の表示。表示専用の整形だけを置く

const NAMES: Readonly<Record<Weekday, string>> = { 0: '日', 1: '月', 2: '火', 3: '水', 4: '木', 5: '金', 6: '土' };

/** 月曜始まりの並び（D2 のボタン・印の並び） */
const MONDAY_FIRST: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

/** D2 の曜日のボタン（月曜始まり） */
export const WEEKDAY_CHOICES: ReadonlyArray<{ value: Weekday; label: string }> = MONDAY_FIRST.map((value) => ({
  value,
  label: NAMES[value],
}));

const same = (a: readonly Weekday[], b: readonly Weekday[]) => a.length === b.length && a.every((d) => b.includes(d));

/**
 * 曜日の印。1曜日「月曜」、月〜金「平日」、土日「土日」、それ以外は月曜始まりで「月・木」。
 * weekdays は Item.weekdays（昇順・重複なし・1〜6個）
 */
export function weekdaysMark(weekdays: readonly Weekday[]): string {
  if (weekdays.length === 1) return `${NAMES[weekdays[0]!]}曜`;
  if (same(weekdays, [1, 2, 3, 4, 5])) return '平日';
  if (same(weekdays, [0, 6])) return '土日';
  return MONDAY_FIRST.filter((d) => weekdays.includes(d))
    .map((d) => NAMES[d])
    .join('・');
}

/**
 * チェックリストの対象日（design.md 5.9）。アドバイスの基準と同じ規則で、端末ローカルの時刻が切り替え時刻（12時）より前なら今日、
 * 以降なら明日。お休みの日は飛ばさない
 */
export function checklistTargetDay(now: Date): AdviceTarget {
  return adviceTargetDate(now, ADVICE_SWITCH_HOUR);
}

/** 対象日に使わない持ち物の読み上げ「（明日は使いません）」 */
export function notNeededText(dayLabel: DayLabel): string {
  return `（${dayLabelText(dayLabel)}は使いません）`;
}

/** 一覧のカードで、対象日に使う持ち物が0件のとき「明日は持ち物なし」 */
export function noItemsOnDayText(dayLabel: DayLabel): string {
  return `${dayLabelText(dayLabel)}は持ち物なし`;
}

/** チェック画面の今回だけの持ち物の印（design.md 5.10。その日だけ表示するので日付は出さない） */
export const ONLY_ON_MARK = '今回だけ';

/**
 * 持ち物の編集（S3）の使う日の印（design.md 5.9・5.10）。曜日は「月曜」「平日」、日付は「12/10(木)」、
 * 日付が対象日より前（終わった持ち物）は「12/10(木)・終了」。毎日の持ち物は null
 */
export function scheduleMark(item: Pick<Item, 'weekdays' | 'onlyOn' | 'isExpiredOn'>, day: LocalDate): string | null {
  if (item.onlyOn !== null) {
    const date = shortDateText(item.onlyOn);
    return item.isExpiredOn(day) ? `${date}・終了` : date;
  }
  return item.weekdays === null ? null : weekdaysMark(item.weekdays);
}

/** D2 の日付の説明「12/10(木) だけ使います。過ぎたら次のリセットで消えます」 */
export function onlyOnHint(date: LocalDate): string {
  return `${shortDateText(date)} だけ使います。過ぎたら次のリセットで消えます`;
}
