import { EXTRACT_LIMITS } from '../../../contract/relay';
import type { EntryDraft } from './entryDrafts';

/** 読み取りに送れる PDF のページ・画像の枚数（合わせて） */
export const IMPORT_IMAGES_MAX = EXTRACT_LIMITS.imagesMax;
/** 読み取りに送れる文字数 */
export const IMPORT_TEXT_MAX_LENGTH = EXTRACT_LIMITS.textMaxLength;
/** 読み取りに使える PDF ファイルの大きさ（開く前に確かめる） */
export const IMPORT_PDF_MAX_BYTES = 20 * 1024 * 1024;
/** PDF の1ページ平均でこれ以上の文字があれば、文字として送る（design-advice.md 1.2） */
export const PDF_TEXT_MIN_CHARS_PER_PAGE = 50;

/**
 * PDF の送り方（design-advice.md Q-A28）。
 * - 空白を除いた文字が1ページ平均 50文字以上なら文字のある PDF（Excel から出力した献立表など）。
 *   表の位置関係（どの日付のマスか）を確かめられるよう、IMPORT_IMAGES_MAX ページまではページ画像も一緒に送る（textAndImages）。
 *   それより多いページは文字だけ（text）
 * - 少なければページ画像だけ（image。スキャンなど）
 */
export type PdfReadMode = 'textAndImages' | 'text' | 'image';

export function pdfReadMode(pageTexts: readonly string[]): PdfReadMode {
  if (pageTexts.length === 0) return 'image';
  const chars = pageTexts.reduce((sum, t) => sum + [...t.replace(/\s+/gu, '')].length, 0);
  if (chars / pageTexts.length < PDF_TEXT_MIN_CHARS_PER_PAGE) return 'image';
  return pageTexts.length <= IMPORT_IMAGES_MAX ? 'textAndImages' : 'text';
}

/** ページごとの文字を1つの文字にする（ページの区切りを残す） */
export function joinPageTexts(pageTexts: readonly string[]): string {
  if (pageTexts.length <= 1) return (pageTexts[0] ?? '').trim();
  return pageTexts.map((t, i) => `--- ${i + 1}ページ ---\n${t.trim()}`).join('\n\n');
}

export function charLength(text: string): number {
  return [...text].length;
}

/** 確認画面では注意のある行を上にまとめる（それ以外は資料の順のまま） */
export function orderForReview(drafts: readonly EntryDraft[]): EntryDraft[] {
  return [...drafts.filter((d) => d.warning !== null), ...drafts.filter((d) => d.warning === null)];
}
