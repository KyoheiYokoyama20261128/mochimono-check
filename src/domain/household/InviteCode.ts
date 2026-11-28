import { ValidationError } from '../checklist/errors';

/** 招待コードに使う文字（紛らわしい O・0・1・I・L を除いた31種） */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;

const INVITE_CODE_PATTERN = new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/**
 * 入力を正規化する（NFKC で全角→半角、大文字化、空白・ハイフン除去）。
 * 6文字の招待コードでなければ ValidationError（field: 'inviteCode'）
 */
export function parseInviteCode(input: string): string {
  const normalized = String(input)
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-‐‑‒–—―−ー]/gu, '');
  if (!INVITE_CODE_PATTERN.test(normalized)) {
    throw new ValidationError('招待コードは6文字です', 'inviteCode');
  }
  return normalized;
}

/** "K7Q4MZ" → "K7Q-4MZ"（表示用）。6文字でなければそのまま返す */
export function formatInviteCode(code: string): string {
  if (code.length !== INVITE_CODE_LENGTH) return code;
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}
