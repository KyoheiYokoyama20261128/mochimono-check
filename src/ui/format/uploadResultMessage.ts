/** 「この端末のリストを共有に移す」の結果の文言（design.md 9.11） */
export function uploadResultMessage(result: { imported: number; skipped: number }): string {
  const { imported, skipped } = result;
  if (imported === 0 && skipped === 0) return '移すリストはありませんでした';
  if (imported === 0) return `${skipped}件のリストはすべて共有済みでした`;
  const main = `${imported}件のリストを共有に移しました`;
  return skipped > 0 ? `${main}（${skipped}件はすでに共有済みでした）` : main;
}
