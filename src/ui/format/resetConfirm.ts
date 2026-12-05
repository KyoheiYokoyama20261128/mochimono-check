/**
 * リセットの確認ダイアログの文言（design.md 5.10）。
 * checked は外れるチェックの数（Checklist.allCheckedCount）、expired は削除する終わった今回だけの持ち物の数（expiredItems(対象日)）
 */
export function resetConfirmText(name: string, checked: number, expired: number): { title: string; message: string } {
  const removal = expired > 0 ? `終わった今回だけの持ち物（${expired}個）を削除します。` : '';
  if (checked === 0) return { title: 'リセットしますか？', message: `「${name}」の${removal}` };
  return { title: 'チェックをすべて外しますか？', message: `「${name}」の${checked}個のチェックが外れます。${removal}` };
}
