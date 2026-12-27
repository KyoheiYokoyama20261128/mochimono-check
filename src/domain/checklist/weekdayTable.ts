import type { Item, ItemIconId, ItemId } from './Item';
import type { Weekday } from './validation';

// 時間割の画面（S11。design.md 5.18）。曜日付きの持ち物を「持ち物 × 月〜金」の表でまとめて直すための決まり。
// 時間割そのものは保存せず、保存するときに持ち物の曜日の変更・追加・削除に直す

/** 表の列（月〜金） */
export const WORKWEEK: readonly Weekday[] = [1, 2, 3, 4, 5];

const isWorkday = (d: Weekday) => WORKWEEK.includes(d);
const sorted = (days: readonly Weekday[]): Weekday[] => [...days].sort((a, b) => a - b);

/** 今の曜日の土日を残して、月〜金を workweek に置き換えた曜日（昇順）。毎日（null）だった持ち物は土日なしとみなす */
export function mergeWorkweek(current: readonly Weekday[] | null, workweek: readonly Weekday[]): Weekday[] {
  return sorted([...(current ?? []).filter((d) => !isWorkday(d)), ...workweek]);
}

/** 表の1行。itemId が null なら、この画面で足したばかりの行 */
export interface WeekdayTableRow {
  readonly itemId: ItemId | null;
  readonly name: string;
  readonly icon: ItemIconId | null;
  /** 土日の曜日（表では直さず、印だけ出す） */
  readonly weekend: readonly Weekday[];
  /** 表を開いたときの月〜金 */
  readonly before: readonly Weekday[];
  /** 今選んでいる月〜金（昇順） */
  readonly days: readonly Weekday[];
}

/** 表に出す行。曜日付きの持ち物だけ（毎日・今回だけの持ち物は出さない）。並びはリストの順 */
export function weekdayTableRows(items: readonly Item[]): WeekdayTableRow[] {
  return items.flatMap((i) => {
    if (i.weekdays === null) return [];
    const days = i.weekdays.filter(isWorkday);
    return [{ itemId: i.id, name: i.label, icon: i.icon, weekend: i.weekdays.filter((d) => !isWorkday(d)), before: days, days }];
  });
}

/** 足したばかりの行（曜日は未選択） */
export function newWeekdayTableRow(name: string, icon: ItemIconId | null): WeekdayTableRow {
  return { itemId: null, name, icon, weekend: [], before: [], days: [] };
}

/** その曜日を使う・使わないを切り替える */
export function toggleWeekdayTableDay(row: WeekdayTableRow, day: Weekday): WeekdayTableRow {
  return { ...row, days: row.days.includes(day) ? row.days.filter((d) => d !== day) : sorted([...row.days, day]) };
}

/** 保存する変更（開いたときから変えた行だけ） */
export interface WeekdayTableDraft {
  /** 月〜金を変える持ち物（土日は保存するときの曜日のまま） */
  readonly updates: readonly { itemId: ItemId; workweek: readonly Weekday[] }[];
  readonly additions: readonly { name: string; icon: ItemIconId | null; weekdays: readonly Weekday[] }[];
  /** 使う曜日が無くなった持ち物（曜日なし＝毎日になってしまうので、残さず削除する） */
  readonly removals: readonly ItemId[];
}

/** 表を、保存する変更に直す。足したばかりで曜日の無い行は追加しない */
export function weekdayTableDraft(rows: readonly WeekdayTableRow[]): WeekdayTableDraft {
  const updates: { itemId: ItemId; workweek: readonly Weekday[] }[] = [];
  const additions: { name: string; icon: ItemIconId | null; weekdays: readonly Weekday[] }[] = [];
  const removals: ItemId[] = [];
  for (const row of rows) {
    if (row.itemId === null) {
      if (row.days.length > 0) additions.push({ name: row.name, icon: row.icon, weekdays: row.days });
    } else if (row.days.length === 0 && row.weekend.length === 0) removals.push(row.itemId);
    else if (row.days.join() !== row.before.join()) updates.push({ itemId: row.itemId, workweek: row.days });
  }
  return { updates, additions, removals };
}

export function isEmptyWeekdayTableDraft(draft: WeekdayTableDraft): boolean {
  return draft.updates.length === 0 && draft.additions.length === 0 && draft.removals.length === 0;
}
