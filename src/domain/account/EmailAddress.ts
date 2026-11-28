import { ValidationError } from '../checklist/errors';

/** メールアドレスの最大文字数 */
export const EMAIL_MAX_LENGTH = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * NFKC・前後空白除去・小文字化したメールアドレスを返す。
 * 形式が違う・254文字を超えるなら ValidationError（field: 'email'）
 */
export function parseEmailAddress(input: string): string {
  const normalized = String(input).normalize('NFKC').trim().toLowerCase();
  if (normalized.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(normalized)) {
    throw new ValidationError('メールアドレスの形式が正しくありません', 'email');
  }
  return normalized;
}
