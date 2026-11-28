import { ValidationError } from '../checklist/errors';

/** ログイン用のワンタイムコードの桁数 */
export const OTP_CODE_LENGTH = 6;

const OTP_CODE_PATTERN = new RegExp(`^[0-9]{${OTP_CODE_LENGTH}}$`);

/** NFKC で全角数字→半角、空白・ハイフン除去。6桁の数字でなければ ValidationError（field: 'code'） */
export function parseOtpCode(input: string): string {
  const normalized = String(input)
    .normalize('NFKC')
    .replace(/[\s\-‐‑‒–—―−ー]/gu, '');
  if (!OTP_CODE_PATTERN.test(normalized)) {
    throw new ValidationError('6桁の数字を入力してください', 'code');
  }
  return normalized;
}

/** 正規化すると6桁のコードになるか（コード入力画面で、6桁そろったら自動で確かめるのに使う） */
export function isCompleteOtpCode(input: string): boolean {
  try {
    parseOtpCode(input);
    return true;
  } catch {
    return false;
  }
}
