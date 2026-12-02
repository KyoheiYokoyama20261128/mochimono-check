import type { PreparedImage } from './ImagePreparer';

/** PDF の読み込み（実装: PdfJsReader。テストでは偽物） */
export interface PdfReader {
  /** ページごとの文字（位置から行ごとに並べ直し、離れた文字はタブで区切る）。開けなければ FileReadError */
  readPageTexts(pdf: ArrayBuffer): Promise<string[]>;
  /** ページを画像にする（maxPages ページまで） */
  renderPages(pdf: ArrayBuffer, maxPages: number, signal?: AbortSignal): Promise<PreparedImage[]>;
}
