import { describe, expect, it } from 'vitest';
import {
  isPushEndpoint,
  isPushMessage,
  parsePushConfigResponse,
  parsePushSendResponse,
  validatePushReadyRequest,
  validatePushTestRequest,
} from './push';

const KEY = 'B' + 'a'.repeat(86);

describe('通知の形（design.md 5.17）', () => {
  it('既知のプッシュサービスの https だけを送り先にする', () => {
    for (const ok of [
      'https://web.push.apple.com/QGuNXjy',
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://wns2-par02p.notify.windows.com/w/?token=AwYAAA',
    ]) {
      expect(isPushEndpoint(ok)).toBe(true);
    }
    for (const ng of [
      'http://web.push.apple.com/Q',
      'https://example.com/push',
      'https://web.push.apple.com.example.com/Q',
      'https://evilpush.apple.com.attacker.test/',
      'https://web.push.apple.com',
      'https://web.push.apple.com/a b',
      `https://web.push.apple.com/${'a'.repeat(2048)}`,
      42,
    ]) {
      expect(isPushEndpoint(ng)).toBe(false);
    }
  });

  it('公開鍵・送った数の応答を確かめる', () => {
    expect(parsePushConfigResponse({ publicKey: KEY })).toEqual({ publicKey: KEY });
    expect(parsePushConfigResponse({ publicKey: 'short' })).toBeNull();
    expect(parsePushConfigResponse(null)).toBeNull();
    expect(parsePushSendResponse({ sent: 2 })).toEqual({ sent: 2 });
    expect(parsePushSendResponse({ sent: -1 })).toBeNull();
    expect(parsePushSendResponse({ sent: 1.5 })).toBeNull();
  });

  it('ready はリストの ID（UUID）だけ、test は送り先だけを受け付ける', () => {
    expect(validatePushReadyRequest({ checklistId: 'C0000000-0000-4000-8000-000000000001' })).toEqual({
      checklistId: 'c0000000-0000-4000-8000-000000000001',
    });
    expect(validatePushReadyRequest({ checklistId: 'x' })).toBeNull();
    expect(validatePushReadyRequest([])).toBeNull();
    expect(validatePushTestRequest({ endpoint: 'https://web.push.apple.com/Q' })).toEqual({ endpoint: 'https://web.push.apple.com/Q' });
    expect(validatePushTestRequest({ endpoint: 'https://example.com/' })).toBeNull();
  });

  it('通知の中身は題名があり、開く場所は一覧かリストだけ', () => {
    const m = { title: 'a', body: '', path: '/lists/c0000000-0000-4000-8000-000000000001', tag: 't' };
    expect(isPushMessage(m)).toBe(true);
    expect(isPushMessage({ ...m, path: '/' })).toBe(true);
    expect(isPushMessage({ ...m, title: '' })).toBe(false);
    expect(isPushMessage({ ...m, path: 'https://example.com/' })).toBe(false);
    expect(isPushMessage({ ...m, path: '/settings' })).toBe(false);
    expect(isPushMessage({ ...m, path: '//example.com' })).toBe(false);
  });
});
