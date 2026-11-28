import { describe, expect, it } from 'vitest';
import { InvalidOtpCodeError, OtpRateLimitError, UnregisteredEmailError } from '../../application/auth/errors';
import { OfflineError } from '../../application/errors';
import { loginErrorMessage } from './loginErrorMessage';
import { UNEXPECTED_ERROR_MESSAGE } from './errorMessage';

describe('loginErrorMessage', () => {
  it('オフラインは「保存できませんでした」ではなくログインの言葉で', () => {
    expect(loginErrorMessage(new OfflineError('write'), 'send')).toMatch(/^オフラインのためコードを送れませんでした/);
    expect(loginErrorMessage(new OfflineError('write'), 'verify')).toMatch(/^オフラインのためコードを確かめられませんでした/);
  });

  it('それ以外は errorMessage と同じ', () => {
    expect(loginErrorMessage(new InvalidOtpCodeError(), 'verify')).toBe('コードが違うか、有効期限が切れています');
    expect(loginErrorMessage(new OtpRateLimitError(), 'send')).toBe('送信が多すぎます。しばらく待ってからもう一度お試しください');
    expect(loginErrorMessage(new UnregisteredEmailError(), 'send')).toBe(
      'このメールアドレスは登録されていません。アドレスが正しいか確かめてください',
    );
    expect(loginErrorMessage(new Error('x'), 'send')).toBe(UNEXPECTED_ERROR_MESSAGE);
  });
});
