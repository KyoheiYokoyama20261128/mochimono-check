import { describe, expect, it } from 'vitest';
import { toBase64Url } from './base64url';
import { BrowserPushGateway, type PushBrowserEnv } from './BrowserPushGateway';

const P256DH = new Uint8Array(65).fill(4);
const AUTH = new Uint8Array(16).fill(7);
const SERVER_KEY = new Uint8Array(65).fill(9);

function fakeSubscription(endpoint: string, serverKey: ArrayBuffer | null = SERVER_KEY.buffer) {
  const sub = {
    endpoint,
    options: { applicationServerKey: serverKey },
    unsubscribed: false,
    getKey: (name: 'p256dh' | 'auth') => (name === 'p256dh' ? P256DH.buffer : AUTH.buffer),
    async unsubscribe() {
      sub.unsubscribed = true;
      return true;
    },
  };
  return sub;
}

function env(overrides: Partial<PushBrowserEnv> = {}) {
  let current: ReturnType<typeof fakeSubscription> | null = null;
  const subscribed: Uint8Array[] = [];
  const pushManager = {
    async getSubscription() {
      return current;
    },
    async subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) {
      expect(options.userVisibleOnly).toBe(true);
      subscribed.push(options.applicationServerKey);
      current = fakeSubscription('https://web.push.apple.com/new', options.applicationServerKey.slice().buffer);
      return current;
    },
  };
  const e: PushBrowserEnv = {
    notification: { permission: 'default', requestPermission: async () => 'granted' },
    getRegistration: async () => ({ pushManager }),
    hasPushManager: true,
    isIos: true,
    standalone: true,
    ...overrides,
  };
  return { e, subscribed, set: (s: ReturnType<typeof fakeSubscription> | null) => (current = s), get: () => current };
}

describe('BrowserPushGateway（design.md 5.17）', () => {
  it('iPhone の Safari（ホーム画面に追加していない）は needsHomeScreen、ほかの非対応は unsupported', () => {
    expect(new BrowserPushGateway(env().e).support()).toBe('supported');
    expect(new BrowserPushGateway(env({ hasPushManager: false, standalone: false }).e).support()).toBe('needsHomeScreen');
    // ホーム画面のアプリでも古い iOS（16.4 より前）は PushManager が無い
    expect(new BrowserPushGateway(env({ hasPushManager: false, standalone: true }).e).support()).toBe('unsupported');
    expect(new BrowserPushGateway(env({ getRegistration: null, isIos: false }).e).support()).toBe('unsupported');
    expect(new BrowserPushGateway(env({ notification: null, isIos: false }).e).support()).toBe('unsupported');
  });

  it('許可の状態を3つに丸める', async () => {
    const a = env({ notification: { permission: 'granted', requestPermission: async () => 'denied' } });
    const g = new BrowserPushGateway(a.e);
    expect(g.permission()).toBe('granted');
    expect(await g.requestPermission()).toBe('denied');
    expect(new BrowserPushGateway(env({ notification: { permission: 'prompt', requestPermission: async () => 'x' } }).e).permission()).toBe(
      'default',
    );
    expect(await new BrowserPushGateway(env({ notification: null }).e).requestPermission()).toBe('denied');
  });

  it('購読の送り先と鍵を base64url で返す', async () => {
    const a = env();
    a.set(fakeSubscription('https://web.push.apple.com/abc'));
    expect(await new BrowserPushGateway(a.e).current()).toEqual({
      endpoint: 'https://web.push.apple.com/abc',
      p256dh: toBase64Url(P256DH),
      auth: toBase64Url(AUTH),
      applicationServerKey: toBase64Url(SERVER_KEY),
    });
    a.set(fakeSubscription('https://web.push.apple.com/abc', null));
    expect((await new BrowserPushGateway(a.e).current())?.applicationServerKey).toBeNull();
  });

  it('公開鍵で購読し、購読をやめられる', async () => {
    const a = env();
    const g = new BrowserPushGateway(a.e);
    const info = await g.subscribe(toBase64Url(SERVER_KEY));
    expect(a.subscribed[0]).toEqual(SERVER_KEY);
    expect(info.applicationServerKey).toBe(toBase64Url(SERVER_KEY));
    const sub = a.get();
    await g.unsubscribe();
    expect(sub?.unsubscribed).toBe(true);
  });

  it('Service Worker が登録されていなければ、購読は無し・購読しようとすると失敗', async () => {
    const g = new BrowserPushGateway(env({ getRegistration: async () => undefined }).e);
    expect(await g.current()).toBeNull();
    await expect(g.subscribe(toBase64Url(SERVER_KEY))).rejects.toThrow();
    await expect(g.unsubscribe()).resolves.toBeUndefined();
  });
});
