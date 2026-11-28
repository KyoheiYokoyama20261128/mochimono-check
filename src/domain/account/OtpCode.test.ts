import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { OTP_CODE_LENGTH, parseOtpCode } from './OtpCode';

describe('parseOtpCode', () => {
  it('6桁の数字を受け付ける', () => {
    expect(OTP_CODE_LENGTH).toBe(6);
    expect(parseOtpCode('012345')).toBe('012345');
  });

  it('全角数字・空白・ハイフン入りを正規化する', () => {
    expect(parseOtpCode('１２３４５６')).toBe('123456');
    expect(parseOtpCode('123 456')).toBe('123456');
    expect(parseOtpCode(' 123-456 ')).toBe('123456');
    expect(parseOtpCode('123　456')).toBe('123456');
  });

  it('5桁・7桁・英字入りはエラー（field: code）', () => {
    for (const bad of ['12345', '1234567', '12345a', 'abcdef', '']) {
      expect(() => parseOtpCode(bad)).toThrow(
        expect.objectContaining({ field: 'code', message: '6桁の数字を入力してください' }),
      );
    }
    expect(() => parseOtpCode('١٢٣٤٥٦')).toThrow(ValidationError);
  });
});
