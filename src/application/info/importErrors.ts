import { IMPORT_IMAGES_MAX, IMPORT_PDF_MAX_BYTES, IMPORT_TEXT_MAX_LENGTH } from '../../domain/info/importRules';
import { UserFacingError } from '../errors';

export type ExtractionFailure = 'limit' | 'tooLarge' | 'invalid' | 'unavailable';

const EXTRACTION_MESSAGES: Record<ExtractionFailure, string> = {
  limit: '今日はこれ以上読み取れません。明日もう一度お試しください',
  tooLarge: '資料が大きすぎます。分けて登録してください',
  invalid: '読み取りに失敗しました。資料を確かめてもう一度お試しください',
  unavailable: '読み取りに失敗しました。時間をおいてもう一度お試しください',
};

/** 読み取りに失敗した（design-advice.md 3.2 の表） */
export class ExtractionError extends UserFacingError {
  constructor(
    readonly reason: ExtractionFailure,
    options?: { cause?: unknown },
    /** 原因の短い印（gemini_404・timeout など）。原因を調べられるよう、失敗の文の後ろに出す */
    readonly detail: string | null = null,
  ) {
    super(detail !== null && (reason === 'unavailable' || reason === 'invalid') ? `${EXTRACTION_MESSAGES[reason]}（原因: ${detail}）` : EXTRACTION_MESSAGES[reason], options);
  }
}

/** 送る前に分かる大きすぎ（枚数・文字数） */
export class ImportTooLargeError extends UserFacingError {
  constructor(readonly kind: 'images' | 'text' | 'file') {
    super(
      kind === 'images'
        ? `資料が大きすぎます。PDF のページ・写真は${IMPORT_IMAGES_MAX}枚までです。分けて登録してください`
        : kind === 'text'
          ? `資料が大きすぎます。文字は${IMPORT_TEXT_MAX_LENGTH.toLocaleString('ja-JP')}文字までです。分けて登録してください`
          : `ファイルが大きすぎます（${IMPORT_PDF_MAX_BYTES / 1024 / 1024}MBまで）。分けて登録してください`,
    );
  }
}

/** ファイルを開けない（壊れた・パスワード付きの PDF、読めない画像） */
export class FileReadError extends UserFacingError {
  constructor(
    readonly kind: 'pdf' | 'image',
    options?: { cause?: unknown },
  ) {
    super(kind === 'pdf' ? 'PDF を開けませんでした（パスワード付きの PDF は読み取れません）' : '画像を読み込めませんでした', options);
  }
}
