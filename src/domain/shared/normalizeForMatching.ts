/**
 * 表記ゆれを吸収した比較用の文字列。
 * NFKC（全角英数→半角・半角カナ→全角）、カタカナ→ひらがな、空白の除去、英字の小文字化。
 * 対象の絞り込み（AudienceKeywords）と持ち物アイコンの候補（design.md 5.7）で使う。
 */
export function normalizeForMatching(text: string): string {
  const nfkc = text.normalize('NFKC');
  let out = '';
  for (const ch of nfkc) {
    const code = ch.codePointAt(0) ?? 0;
    // カタカナ（ァ〜ヶ）→ ひらがな
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
  }
  return out.replace(/\s+/gu, '').toLowerCase();
}
