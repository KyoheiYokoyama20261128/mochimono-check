import { BackupImportError } from '../../application/BackupService';
import { UserFacingError } from '../../application/errors';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { DomainError, ValidationError } from '../../domain/checklist/errors';

/** 想定外のエラー（保存領域がいっぱい・壊れているなど）のときの文言 */
export const UNEXPECTED_ERROR_MESSAGE = 'うまくいきませんでした。もう一度お試しください';

/** エラーを画面に出す日本語の文言にする。ドメイン・バックアップ・データの版・UserFacingError は message をそのまま使う */
export function errorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  if (error instanceof DomainError || error instanceof BackupImportError || error instanceof NewerDataVersionError) {
    return error.message;
  }
  return UNEXPECTED_ERROR_MESSAGE;
}

/** 入力欄の横に出すエラー（ValidationError）なら { field, message }、それ以外は null */
export function validationErrorOf(error: unknown): { field: string; message: string } | null {
  return error instanceof ValidationError ? { field: error.field, message: error.message } : null;
}
