import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { formatInviteCode, INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH, parseInviteCode } from './InviteCode';

describe('parseInviteCode', () => {
  it('そのままの6文字を受け付ける', () => {
    expect(parseInviteCode('K7Q4MZ')).toBe('K7Q4MZ');
  });

  it('小文字・ハイフン・空白を正規化する', () => {
    expect(parseInviteCode('k7q-4mz')).toBe('K7Q4MZ');
    expect(parseInviteCode(' K7Q 4MZ ')).toBe('K7Q4MZ');
    expect(parseInviteCode('K7Q　4MZ')).toBe('K7Q4MZ');
  });

  it('全角英数字・全角ハイフンを半角にする', () => {
    expect(parseInviteCode('Ｋ７Ｑ－４ＭＺ')).toBe('K7Q4MZ');
    expect(parseInviteCode('ｋ７ｑ４ｍｚ')).toBe('K7Q4MZ');
  });

  it('紛らわしい文字 O・0・1・I・L を含むとエラー', () => {
    for (const bad of ['K7Q4MO', 'K7Q4M0', 'K7Q4M1', 'K7Q4MI', 'K7Q4ML', 'k7q4ml']) {
      expect(() => parseInviteCode(bad)).toThrow(ValidationError);
    }
  });

  it('5文字・7文字・空・記号入りはエラー（field: inviteCode、「招待コードは6文字です」）', () => {
    for (const bad of ['K7Q4M', 'K7Q4MZA', '', '------', 'K7Q4M!']) {
      expect(() => parseInviteCode(bad)).toThrow(
        expect.objectContaining({ field: 'inviteCode', message: '招待コードは6文字です' }),
      );
    }
  });

  it('使える文字は31種', () => {
    expect(INVITE_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(INVITE_CODE_ALPHABET).size).toBe(31);
    expect(INVITE_CODE_LENGTH).toBe(6);
    expect(parseInviteCode(INVITE_CODE_ALPHABET.slice(0, 6))).toBe('ABCDEF');
    expect(parseInviteCode(INVITE_CODE_ALPHABET.slice(-6))).toBe('456789');
  });
});

describe('formatInviteCode', () => {
  it('3文字ずつハイフンで区切る', () => {
    expect(formatInviteCode('K7Q4MZ')).toBe('K7Q-4MZ');
  });

  it('parseInviteCode と往復できる', () => {
    expect(parseInviteCode(formatInviteCode('K7Q4MZ'))).toBe('K7Q4MZ');
  });
});
