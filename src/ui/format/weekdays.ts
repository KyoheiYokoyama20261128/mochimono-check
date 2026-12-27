import {
  adviceTargetDate,
  dayLabelText,
  targetDateStartsAt,
  targetDateStartTime,
  type AdviceTarget,
  type DayLabel,
} from '../../domain/advice/targetDate';
import type { Item, Weekday } from '../../domain/checklist/Item';
import { LocalDate } from '../../domain/shared/LocalDate';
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

/** 曜日の1文字の名前「月」 */
export function weekdayName(day: Weekday): string {
  return NAMES[day];
}

/** 時間割の行で、表に無い土日の印「土」「日」「土日」（design.md 5.18） */
export function weekendMark(weekend: readonly Weekday[]): string {
  return MONDAY_FIRST.filter((d) => weekend.includes(d))
    .map((d) => NAMES[d])
    .join('');
}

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
 * 曜日の並びを、続く曜日を「〜」でつないだ文にする（通知が届く日。design.md 5.17・Q30）。
 * 例: 日〜木・月〜金・土・日・月・水・金・火〜木・日。週をまたいで続く曜日もつなぐ（土〜月）。
 * 並びは月曜始まりで、つながりの最初の曜日の順。7曜日すべては「毎日」。空なら空文字
 */
export function weekdayRunsText(weekdays: readonly Weekday[]): string {
  const set = new Set(weekdays);
  if (set.size === 7) return '毎日';
  const runs: Weekday[][] = [];
  for (const start of MONDAY_FIRST) {
    // つながりの最初（前の日を選んでいない曜日）から、続く曜日を集める
    if (!set.has(start) || set.has(((start + 6) % 7) as Weekday)) continue;
    const run: Weekday[] = [start];
    for (let d = ((start + 1) % 7) as Weekday; set.has(d); d = ((d + 1) % 7) as Weekday) run.push(d);
    runs.push(run);
  }
  return runs
    .map((run) => (run.length >= 3 ? `${NAMES[run[0]!]}〜${NAMES[run[run.length - 1]!]}` : run.map((d) => NAMES[d]).join('・')))
    .join('・');
}

/**
 * チェックリストの対象日（design.md 5.9）。アドバイスの基準と同じ規則で、端末ローカルの時刻が切り替え時刻（12時）より前なら今日、
 * 以降なら明日。お休みの日は飛ばさない
 */
export function checklistTargetDay(now: Date): AdviceTarget {
  return adviceTargetDate(now, ADVICE_SWITCH_HOUR);
}

/** チェックリストの準備の区切り（対象日 day が対象日になる時刻。前の日の12時）。これより前のチェックは前回の準備（design.md 5.16） */
export function checklistRoundStart(day: LocalDate): Date {
  return targetDateStartTime(day, ADVICE_SWITCH_HOUR);
}

/** 前回の準備のときの説明「12/11(木) の分のチェックが残っています」。lastActionAt はいちばん新しいチェック・スキップの時刻（5.16） */
export function earlierRoundText(lastActionAt: Date): string {
  return `${shortDateText(checklistTargetDay(lastActionAt).date)} の分のチェックが残っています`;
}

/** 対象日に使わない持ち物の読み上げ「（明日は使いません）」 */
export function notNeededText(dayLabel: DayLabel): string {
  return `（${dayLabelText(dayLabel)}は使いません）`;
}

/** チェック画面で、対象日に使わない持ち物をたたむ見出し「明日使わない持ち物 6件」（design.md 5.18） */
export function unusedItemsText(dayLabel: DayLabel, count: number): string {
  return `${dayLabelText(dayLabel)}使わない持ち物 ${count}件`;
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

/**
 * D2 の日付の説明「12/10(木) に使う持ち物です。前の日の12時からチェック画面に出て、過ぎたら次のリセットで消えます」
 * （design.md 5.10・Q21。日付は持って行く日で、チェック画面には対象日になる前の日の切り替え時刻から出る）
 */
export function onlyOnHint(date: LocalDate): string {
  return `${shortDateText(date)} に使う持ち物です。前の日の${ADVICE_SWITCH_HOUR}時からチェック画面に出て、過ぎたら次のリセットで消えます`;
}

/** 日付の持ち物がチェック画面に出はじめる時刻「今日 12時」「明日 12時」「12/14(月) 12時」（design.md 5.10・Q21） */
export function shownFromText(date: LocalDate, now: Date): string {
  const start = targetDateStartsAt(date, ADVICE_SWITCH_HOUR);
  const today = LocalDate.fromDate(now);
  const day = start.date.equals(today) ? '今日' : start.date.equals(today.plusDays(1)) ? '明日' : shortDateText(start.date);
  return `${day} ${start.hour}時`;
}

/** 知らせに並べる名前の数（これより多ければ「ほか n件」。design-advice.md 5.2） */
const NOTICE_NAMES_MAX = 3;

/** 「「お弁当」「水筒」」。4件以上は「「お弁当」「水筒」「帽子」ほか1件」 */
export function quotedNames(names: readonly string[]): string {
  const shown = names.slice(0, NOTICE_NAMES_MAX).map((n) => `「${n}」`).join('');
  const rest = names.length - NOTICE_NAMES_MAX;
  return rest > 0 ? `${shown}ほか${rest}件` : shown;
}

/**
 * 今回だけの持ち物を足したあとの知らせ（design.md 5.10・Q21。names は追加シートで足した持ち物の名前。Q-A43）。
 * チェック画面（listName なし）「「お弁当」を 12/7(月) の持ち物に追加しました。今日 12時からこの画面に出ます」、
 * 資料の中身（listName あり）「「お弁当」を「保育園」の 12/15(火) の持ち物に追加しました。12/14(月) 12時からチェック画面に出ます」。
 * 日付がもうチェック画面に出ている（対象日より後でない）なら後半は付けない
 */
export function addedOnlyOnNotice(added: { names: readonly string[]; date: LocalDate; listName?: string }, now: Date): string {
  const date = shortDateText(added.date);
  const names = quotedNames(added.names);
  const head =
    added.listName === undefined
      ? `${names}を ${date} の持ち物に追加しました`
      : `${names}を「${added.listName}」の ${date} の持ち物に追加しました`;
  if (!isShownLater(added.date, now)) return head;
  const screen = added.listName === undefined ? 'この画面' : 'チェック画面';
  return `${head}。${shownFromText(added.date, now)}から${screen}に出ます`;
}

/** 日付の持ち物がまだチェック画面に出ていない（日付が対象日より後）か */
export function isShownLater(date: LocalDate, now: Date): boolean {
  return date.compareTo(checklistTargetDay(now).date) > 0;
}
