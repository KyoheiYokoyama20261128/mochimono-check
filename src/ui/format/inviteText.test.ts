import { describe, expect, it } from 'vitest';
import { formatInviteExpiry, inviteShareText } from './inviteText';

// テストは TZ=Asia/Tokyo で実行される
const now = new Date(2026, 10, 28, 7, 30); // 2026/11/28 7:30 JST

describe('formatInviteExpiry', () => {
  it('24時間後は「明日 7:30」', () => {
    expect(formatInviteExpiry(new Date(2026, 10, 29, 7, 30), now)).toBe('明日 7:30');
  });

  it('今日のうちなら「今日 23:00」', () => {
    expect(formatInviteExpiry(new Date(2026, 10, 28, 23, 0), now)).toBe('今日 23:00');
  });

  it('月末をまたいだ明日も明日', () => {
    expect(formatInviteExpiry(new Date(2026, 11, 1, 6, 0), new Date(2026, 10, 30, 6, 0))).toBe('明日 6:00');
  });

  it('それ以降は日付、年が違えば年も', () => {
    expect(formatInviteExpiry(new Date(2026, 10, 30, 8, 5), now)).toBe('11/30 8:05');
    expect(formatInviteExpiry(new Date(2027, 0, 1, 8, 0), new Date(2026, 11, 30, 8, 0))).toBe('2027/1/1 8:00');
  });

  it('年をまたいだ明日（12/31 → 1/1）も明日', () => {
    expect(formatInviteExpiry(new Date(2027, 0, 1, 8, 0), new Date(2026, 11, 31, 8, 0))).toBe('明日 8:00');
  });
});

describe('inviteShareText', () => {
  it('コードと有効期限とアプリの URL', () => {
    expect(inviteShareText('K7Q-4MZ', 'https://example.github.io/mochimono-check/')).toBe(
      '持ち物チェックの招待コード：K7Q-4MZ（24時間有効）\nhttps://example.github.io/mochimono-check/',
    );
  });
});
