import { weekdayText } from '../../domain/advice/targetDate';
import type { MemberId } from '../../domain/household/Member';
import type { InfoEntry } from '../../domain/info/InfoEntry';
import type { InfoMethod, InfoSource } from '../../domain/info/InfoSource';
import type { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import type { LocalDate } from '../../domain/shared/LocalDate';

/** 「2026年12月」 */
export function yearMonthText(ym: YearMonth): string {
  return `${ym.year}年${ym.month}月`;
}

/** 「2026年12月」「2026年4月〜2027年3月」 */
export function periodText(period: YearMonthRange): string {
  return period.months === 1 ? yearMonthText(period.from) : `${yearMonthText(period.from)}〜${yearMonthText(period.to)}`;
}

/** 「12/2(水)」 */
export function shortDateText(date: LocalDate): string {
  return `${date.month}/${date.day}(${weekdayText(date)})`;
}

/** 「項目 14件・日付なし 2件」 */
export function entryCountText(entries: readonly InfoEntry[]): string {
  const undated = entries.filter((e) => e.date === null).length;
  const dated = entries.length - undated;
  return undated === 0 ? `項目 ${dated}件` : `項目 ${dated}件・日付なし ${undated}件`;
}

/** 日付のない項目の添え書き「12月」「期間中」 */
export function undatedLabel(entry: { month: YearMonth | null }): string {
  return entry.month === null ? '期間中' : `${entry.month.month}月`;
}

export const METHOD_LABELS: Readonly<Record<InfoMethod, string>> = {
  pdf: 'PDF',
  image: '写真・画像',
  text: 'テキスト',
  manual: '手入力',
};

/**
 * 「登録：ママ 11/30」「更新：パパ 12/1」（共有モードだけ。名前が分からなければ null）。
 * 作成後に直していれば更新した人
 */
export function sourceByText(source: InfoSource, names: ReadonlyMap<MemberId, string> | null): string | null {
  if (names === null) return null;
  const updated = source.updatedAt.getTime() !== source.createdAt.getTime();
  const by = updated ? source.updatedBy : source.createdBy;
  const at = updated ? source.updatedAt : source.createdAt;
  const name = by === null ? null : (names.get(by) ?? null);
  const date = `${at.getMonth() + 1}/${at.getDate()}`;
  return `${updated ? '更新' : '登録'}：${name ?? '（抜けたメンバー）'} ${date}`;
}
