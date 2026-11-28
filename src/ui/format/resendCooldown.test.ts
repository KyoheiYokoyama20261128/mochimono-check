import { describe, expect, it } from 'vitest';
import { RESEND_COOLDOWN_SECONDS, resendRemainingSeconds } from './resendCooldown';

describe('resendRemainingSeconds', () => {
  const sentAt = 1_000_000;

  it('送った直後は60秒', () => {
    expect(RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(resendRemainingSeconds(sentAt, sentAt)).toBe(60);
  });

  it('端数は切り上げ（0.5秒残りは1秒）', () => {
    expect(resendRemainingSeconds(sentAt, sentAt + 59_500)).toBe(1);
    expect(resendRemainingSeconds(sentAt, sentAt + 1)).toBe(60);
  });

  it('60秒たったら0（それ以降も0）', () => {
    expect(resendRemainingSeconds(sentAt, sentAt + 60_000)).toBe(0);
    expect(resendRemainingSeconds(sentAt, sentAt + 600_000)).toBe(0);
  });
});
