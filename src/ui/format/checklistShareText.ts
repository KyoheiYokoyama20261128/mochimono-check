import type { Item } from '../../domain/checklist/Item';
import { weekdaysMark } from './weekdays';

/**
 * 「リストを文章で送る」の文面（design.md 5.8）。
 * 1行目に「{リスト名}の持ち物」、続けて持ち物を並び順どおり1行ずつ「・着替え ×3」（labels は shareLabel）。
 * チェックの状態・誰がチェックしたか・アイコンは入れない
 */
export function checklistShareText(name: string, labels: readonly string[]): string {
  return [`${name}の持ち物`, ...labels.map((label) => `・${label}`)].join('\n');
}

/** 文面の1行分「着替え ×3」。曜日付きなら「シーツ（月曜）」（design.md 5.9）、今回だけなら「お弁当（12/10だけ）」（5.10） */
export function shareLabel(item: Pick<Item, 'label' | 'weekdays' | 'onlyOn'>): string {
  if (item.onlyOn !== null) return `${item.label}（${item.onlyOn.month}/${item.onlyOn.day}だけ）`;
  return item.weekdays === null ? item.label : `${item.label}（${weekdaysMark(item.weekdays)}）`;
}
