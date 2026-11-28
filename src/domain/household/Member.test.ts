import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { DISPLAY_NAME_MAX_LENGTH, Member, normalizeDisplayName } from './Member';

describe('normalizeDisplayName', () => {
  it('前後の空白（全角空白を含む）を除く', () => {
    expect(normalizeDisplayName('  パパ ')).toBe('パパ');
    expect(normalizeDisplayName('　ママ　')).toBe('ママ');
  });

  it('空・空白のみはエラー（field: displayName、「表示名を入力してください」）', () => {
    for (const input of ['', '   ', '　　']) {
      expect(() => normalizeDisplayName(input)).toThrow(
        expect.objectContaining({ field: 'displayName', message: '表示名を入力してください' }),
      );
    }
    expect(() => normalizeDisplayName(null)).toThrow(ValidationError);
    expect(() => normalizeDisplayName(42)).toThrow(ValidationError);
  });

  it('10文字まで OK、11文字はエラー', () => {
    expect(DISPLAY_NAME_MAX_LENGTH).toBe(10);
    expect(normalizeDisplayName('あ'.repeat(10))).toBe('あ'.repeat(10));
    expect(() => normalizeDisplayName('あ'.repeat(11))).toThrow(
      expect.objectContaining({ field: 'displayName', message: '表示名は10文字以内にしてください' }),
    );
  });

  it('絵文字はコードポイント単位で数える（10文字の絵文字入りは OK）', () => {
    const name = '😀'.repeat(5) + 'パパママです';
    expect([...name]).toHaveLength(11);
    expect(() => normalizeDisplayName(name)).toThrow(ValidationError);
    const ok = '😀'.repeat(10);
    expect(ok.length).toBe(20);
    expect(normalizeDisplayName(ok)).toBe(ok);
  });
});

describe('Member', () => {
  it('create は表示名を正規化する', () => {
    const m = Member.create({ id: 'm1', displayName: ' パパ ' });
    expect(m.id).toBe('m1');
    expect(m.displayName).toBe('パパ');
    expect(Object.isFrozen(m)).toBe(true);
  });

  it('create は空の ID・不正な表示名を拒否する', () => {
    expect(() => Member.create({ id: '', displayName: 'パパ' })).toThrow(ValidationError);
    expect(() => Member.create({ id: 'm1', displayName: '' })).toThrow(ValidationError);
    expect(() => Member.create({ id: 'm1', displayName: 'あ'.repeat(11) })).toThrow(ValidationError);
  });

  it('equals は ID と表示名で比べる', () => {
    const a = Member.create({ id: 'm1', displayName: 'パパ' });
    expect(a.equals(Member.create({ id: 'm1', displayName: 'パパ' }))).toBe(true);
    expect(a.equals(Member.create({ id: 'm1', displayName: 'とうちゃん' }))).toBe(false);
    expect(a.equals(Member.create({ id: 'm2', displayName: 'パパ' }))).toBe(false);
  });
});
