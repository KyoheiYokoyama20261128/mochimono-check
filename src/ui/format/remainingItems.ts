/** 一覧のカードに残りの持ち物の名前を出す最大の数（これより多ければ出さない。design.md 4.1 S1） */
export const REMAINING_NAMES_MAX = 3;

/**
 * 一覧のカードの「あと：帽子、水筒」（design.md 4.1 S1）。
 * 1つ以上チェックしていて、残りが1〜3個のときだけ文字列を返す（まだ始めていない・準備OK・残りが多いときは null）。
 * names は Checklist.uncheckedItems() の名前（並び順どおり）
 */
export function formatRemainingItems(names: readonly string[], checkedCount: number): string | null {
  if (checkedCount === 0 || names.length === 0 || names.length > REMAINING_NAMES_MAX) return null;
  return `あと：${names.join('、')}`;
}
