import { describe, expect, it } from 'vitest';
import { blankEntryDraft } from './entryDrafts';
import { charLength, joinPageTexts, orderForReview, pdfReadMode } from './importRules';

describe('importRules', () => {
  it('1ページ平均 50文字以上なら文字とページ画像、少なければ画像だけ（空白は数えない）', () => {
    expect(pdfReadMode(['あ'.repeat(50)])).toBe('textAndImages');
    expect(pdfReadMode(['あ'.repeat(49)])).toBe('image');
    expect(pdfReadMode(['あ'.repeat(100), ''])).toBe('textAndImages');
    expect(pdfReadMode(['あ'.repeat(99), ''])).toBe('image');
    expect(pdfReadMode([' \n\t'.repeat(100)])).toBe('image');
    expect(pdfReadMode([])).toBe('image');
  });

  it('文字のある PDF で、ページ画像を付けるのは 10ページまで。それより多ければ文字だけ', () => {
    expect(pdfReadMode(Array.from({ length: 10 }, () => 'あ'.repeat(50)))).toBe('textAndImages');
    expect(pdfReadMode(Array.from({ length: 11 }, () => 'あ'.repeat(50)))).toBe('text');
    // 画像だけのときの枚数の上限は InfoImportService で確かめる（11ページ以上は「分けて登録」）
    expect(pdfReadMode(Array.from({ length: 11 }, () => ''))).toBe('image');
  });

  it('ページの文字をつなぐ', () => {
    expect(joinPageTexts(['  12/2 上履き  '])).toBe('12/2 上履き');
    expect(joinPageTexts(['a', 'b'])).toBe('--- 1ページ ---\na\n\n--- 2ページ ---\nb');
    expect(joinPageTexts([])).toBe('');
    expect(charLength('🍙あ')).toBe(2);
  });

  it('注意のある行を上にまとめ、ほかは順のまま', () => {
    const rows = ['a', 'b', 'c', 'd'].map((k) => blankEntryDraft(k));
    const marked = rows.map((r) => (r.key === 'b' || r.key === 'd' ? { ...r, warning: '日付を確認してください' } : r));
    expect(orderForReview(marked).map((r) => r.key)).toEqual(['b', 'd', 'a', 'c']);
  });
});
