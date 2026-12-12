/**
 * リセットの確認ダイアログの文言（design.md 5.10・5.13）。
 * checked は外れるチェックの数（Checklist.allCheckedCount）、expired は削除する終わった今回だけの持ち物の数（expiredItems(対象日)）、
 * skipped は外れるスキップの数（Checklist.allSkippedCount）
 */
export function resetConfirmText(
  name: string,
  checked: number,
  expired: number,
  skipped = 0,
): { title: string; message: string } {
  const skip = skipped > 0 ? `「今回なし」（${skipped}個）も元に戻ります。` : '';
  const removal = expired > 0 ? `終わった今回だけの持ち物（${expired}個）を削除します。` : '';
  if (checked === 0) {
    const rest = skipped > 0 ? `「今回なし」（${skipped}個）が元に戻ります。${removal}` : removal;
    return { title: 'リセットしますか？', message: `「${name}」の${rest}` };
  }
  return { title: 'チェックをすべて外しますか？', message: `「${name}」の${checked}個のチェックが外れます。${skip}${removal}` };
}
