import { describe, expect, it } from 'vitest';
import { BackupImportError } from '../../application/BackupService';
import { ChecklistNotFoundError, ValidationError } from '../../domain/checklist/errors';
import { errorMessage, UNEXPECTED_ERROR_MESSAGE, validationErrorOf } from './errorMessage';

describe('errorMessage', () => {
  it('ドメインのエラーは message をそのまま使う', () => {
    expect(errorMessage(new ValidationError('リスト名を入力してください', 'name'))).toBe('リスト名を入力してください');
    expect(errorMessage(new ChecklistNotFoundError('x'))).toBe('リストが見つかりません（x）');
  });

  it('バックアップの読み込みエラーは message をそのまま使う', () => {
    expect(errorMessage(new BackupImportError())).toMatch(/^バックアップファイルを読み込めませんでした/);
  });

  it('想定外のエラーは共通の文言（英語の内部メッセージは出さない）', () => {
    expect(errorMessage(new Error('QuotaExceededError'))).toBe(UNEXPECTED_ERROR_MESSAGE);
    expect(errorMessage('boom')).toBe(UNEXPECTED_ERROR_MESSAGE);
  });
});

describe('validationErrorOf', () => {
  it('ValidationError なら項目と文言を返す', () => {
    expect(validationErrorOf(new ValidationError('数量は1〜99の整数にしてください', 'quantity'))).toEqual({
      field: 'quantity',
      message: '数量は1〜99の整数にしてください',
    });
  });

  it('それ以外は null', () => {
    expect(validationErrorOf(new ChecklistNotFoundError('x'))).toBeNull();
    expect(validationErrorOf(new Error('x'))).toBeNull();
  });
});
