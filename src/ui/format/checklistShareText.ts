/**
 * 「リストを文章で送る」の文面（design.md 5.8）。
 * 1行目に「{リスト名}の持ち物」、続けて持ち物を並び順どおり1行ずつ「・着替え ×3」（labels は Item.label）。
 * チェックの状態・誰がチェックしたか・アイコンは入れない
 */
export function checklistShareText(name: string, labels: readonly string[]): string {
  return [`${name}の持ち物`, ...labels.map((label) => `・${label}`)].join('\n');
}
