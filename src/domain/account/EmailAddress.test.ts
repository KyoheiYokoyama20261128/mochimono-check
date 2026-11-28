import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { parseEmailAddress } from './EmailAddress';

describe('parseEmailAddress', () => {
  it('前後の空白を除き、小文字にする', () => {
    expect(parseEmailAddress('  Papa@Example.COM ')).toBe('papa@example.com');
  });

  it('全角の英数字・＠を半角にする', () => {
    expect(parseEmailAddress('ｐａｐａ＠ｅｘａｍｐｌｅ．ｃｏｍ')).toBe('papa@example.com');
    expect(parseEmailAddress('papa＠example.com')).toBe('papa@example.com');
  });

  it('形式が違えばエラー（field: email）', () => {
    for (const bad of ['', 'papa', 'papa@', '@example.com', 'papa@example', 'pa pa@example.com', 'a@b@c.com']) {
      expect(() => parseEmailAddress(bad)).toThrow(
        expect.objectContaining({ field: 'email', message: 'メールアドレスの形式が正しくありません' }),
      );
    }
  });

  it('254文字まで OK、255文字はエラー', () => {
    const domain = '@example.com';
    const ok = 'a'.repeat(254 - domain.length) + domain;
    expect(parseEmailAddress(ok)).toBe(ok);
    expect(() => parseEmailAddress('a' + ok)).toThrow(ValidationError);
  });
});
