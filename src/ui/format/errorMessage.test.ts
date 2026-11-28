import { describe, expect, it } from 'vitest';
import { BackupImportError } from '../../application/BackupService';
import { InvalidOtpCodeError } from '../../application/auth/errors';
import { OfflineError, RemoteServiceError, UserFacingError } from '../../application/errors';
import { InvalidInviteCodeError } from '../../application/household/errors';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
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

  it('新しいバージョンのデータのエラーは再読み込みを促す文言', () => {
    expect(errorMessage(new NewerDataVersionError(2))).toBe('新しいバージョンのデータです。アプリを再読み込みしてください');
  });

  it('UserFacingError（オフライン・通信・認証・世帯のエラー）は message をそのまま使う', () => {
    expect(errorMessage(new OfflineError('write'))).toBe('オフラインのため保存できませんでした');
    expect(errorMessage(new OfflineError('read'))).toBe('オフラインのため読み込めませんでした');
    expect(errorMessage(new RemoteServiceError())).toBe('通信でエラーが起きました。時間をおいてもう一度お試しください');
    expect(errorMessage(new InvalidOtpCodeError())).toBe('コードが違うか、有効期限が切れています');
    expect(errorMessage(new InvalidInviteCodeError())).toBe('招待コードが違うか、有効期限が切れています');
    expect(errorMessage(new UserFacingError('任意の文言'))).toBe('任意の文言');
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
