import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import {
  PushNotAvailableError,
  PushService,
  type PushGateway,
  type PushPermission,
  type PushRelay,
  type PushSubscriptionInfo,
  type PushSubscriptionRegistry,
  type PushSupport,
} from './PushService';

const KEY = 'K'.repeat(87);
const OTHER_KEY = 'O'.repeat(87);
const now = new Date('2026-12-12T11:00:00Z');

class FakeGateway implements PushGateway {
  supportValue: PushSupport = 'supported';
  permissionValue: PushPermission = 'default';
  answer: PushPermission = 'granted';
  sub: PushSubscriptionInfo | null = null;
  readonly calls: string[] = [];
  support() {
    return this.supportValue;
  }
  permission() {
    return this.permissionValue;
  }
  async requestPermission() {
    this.calls.push('requestPermission');
    this.permissionValue = this.answer;
    return this.answer;
  }
  async current() {
    return this.sub;
  }
  async subscribe(publicKey: string) {
    this.calls.push(`subscribe:${publicKey.slice(0, 1)}`);
    this.sub = { endpoint: `https://web.push.apple.com/${publicKey.slice(0, 1)}`, p256dh: 'p', auth: 'a', applicationServerKey: publicKey };
    return this.sub;
  }
  async unsubscribe() {
    this.calls.push('unsubscribe');
    this.sub = null;
  }
}

class FakeRelay implements PushRelay {
  key: string | null = KEY;
  fail = false;
  keyCalls = 0;
  readonly ready: string[] = [];
  readonly tests: string[] = [];
  async publicKey() {
    this.keyCalls++;
    if (this.fail) throw new Error('offline');
    return this.key;
  }
  async announceReady(checklistId: string) {
    if (this.fail) throw new Error('offline');
    this.ready.push(checklistId);
  }
  async sendTest(endpoint: string) {
    this.tests.push(endpoint);
    return 1;
  }
}

class FakeRegistry implements PushSubscriptionRegistry {
  readonly saved: PushSubscriptionInfo[] = [];
  readonly removed: string[] = [];
  failRemove = false;
  async save(s: PushSubscriptionInfo) {
    this.saved.push(s);
  }
  async remove(endpoint: string) {
    if (this.failRemove) throw new Error('offline');
    this.removed.push(endpoint);
  }
}

function setup(relay: FakeRelay | null = new FakeRelay()) {
  const gateway = new FakeGateway();
  const registry = new FakeRegistry();
  const logger = { warn: vi.fn() };
  const service = new PushService({ gateway, relay, registry, logger });
  return { gateway, relay, registry, logger, service };
}

describe('PushService（design.md 5.17）', () => {
  it('使えない端末・ビルドでは理由を返す', async () => {
    const a = setup();
    a.gateway.supportValue = 'needsHomeScreen';
    expect(await a.service.status()).toEqual({ kind: 'needsHomeScreen' });
    a.gateway.supportValue = 'unsupported';
    expect(await a.service.status()).toEqual({ kind: 'unsupported' });
    expect(await setup(null).service.status()).toEqual({ kind: 'noRelay' });
    const b = setup();
    b.relay!.key = null;
    expect(await b.service.status()).toEqual({ kind: 'notConfigured' });
    const c = setup();
    c.relay!.fail = true;
    expect(await c.service.status()).toEqual({ kind: 'unreachable' });
  });

  it('許可を求めてから購読し、サーバーに記録する', async () => {
    const { service, gateway, registry } = setup();
    expect(await service.status()).toEqual({ kind: 'ready', permission: 'default', subscribed: false });
    expect(await service.enable()).toBe('enabled');
    expect(gateway.calls).toEqual(['requestPermission', 'subscribe:K']);
    expect(registry.saved).toHaveLength(1);
    expect(await service.status()).toEqual({ kind: 'ready', permission: 'granted', subscribed: true });
  });

  it('拒否・決めずに閉じたら購読しない', async () => {
    const a = setup();
    a.gateway.answer = 'denied';
    expect(await a.service.enable()).toBe('denied');
    a.gateway.answer = 'default';
    expect(await a.service.enable()).toBe('dismissed');
    expect(a.gateway.calls).not.toContain('subscribe:K');
    expect(a.registry.saved).toHaveLength(0);
  });

  it('使えない端末で enable は PushNotAvailableError', async () => {
    const a = setup();
    a.gateway.supportValue = 'needsHomeScreen';
    await expect(a.service.enable()).rejects.toBeInstanceOf(PushNotAvailableError);
    await expect(setup(null).service.enable()).rejects.toBeInstanceOf(PushNotAvailableError);
  });

  it('受け取らないにすると、サーバーの記録を消して購読をやめる（記録を消せなくても購読はやめる）', async () => {
    const a = setup();
    await a.service.enable();
    await a.service.disable();
    expect(a.registry.removed).toEqual(['https://web.push.apple.com/K']);
    expect(a.gateway.sub).toBeNull();
    const b = setup();
    await b.service.enable();
    b.registry.failRemove = true;
    await b.service.disable();
    expect(b.gateway.sub).toBeNull();
    expect(b.logger.warn).toHaveBeenCalled();
  });

  it('起動時に、購読していればサーバーの記録を新しくし、鍵が変わっていたら購読し直す', async () => {
    const a = setup();
    a.gateway.permissionValue = 'granted';
    a.gateway.sub = { endpoint: 'https://web.push.apple.com/old', p256dh: 'p', auth: 'a', applicationServerKey: KEY };
    await a.service.sync();
    expect(a.registry.saved.map((s) => s.endpoint)).toEqual(['https://web.push.apple.com/old']);

    const b = setup();
    b.gateway.permissionValue = 'granted';
    b.gateway.sub = { endpoint: 'https://web.push.apple.com/old', p256dh: 'p', auth: 'a', applicationServerKey: OTHER_KEY };
    await b.service.sync();
    expect(b.gateway.calls).toEqual(['unsubscribe', 'subscribe:K']);
    expect(b.registry.saved.map((s) => s.endpoint)).toEqual(['https://web.push.apple.com/K']);
  });

  it('起動時に、許可していない・購読していない・失敗したときは何もしない', async () => {
    const a = setup();
    await a.service.sync();
    a.gateway.permissionValue = 'granted';
    await a.service.sync();
    expect(a.registry.saved).toHaveLength(0);
    expect(a.relay!.keyCalls).toBe(0);
    const b = setup();
    b.gateway.permissionValue = 'granted';
    b.gateway.sub = { endpoint: 'https://web.push.apple.com/x', p256dh: 'p', auth: 'a', applicationServerKey: KEY };
    b.relay!.fail = true;
    await expect(b.service.sync()).resolves.toBeUndefined();
    expect(b.logger.warn).toHaveBeenCalled();
  });

  it('公開鍵は1回だけ読む', async () => {
    const { service, relay } = setup();
    await service.status();
    await service.status();
    await service.enable();
    expect(relay!.keyCalls).toBe(1);
  });

  it('試しに送るのは、この端末の送り先', async () => {
    const { service, relay } = setup();
    await expect(service.sendTest()).rejects.toBeInstanceOf(PushNotAvailableError);
    await service.enable();
    expect(await service.sendTest()).toBe(1);
    expect(relay!.tests).toEqual(['https://web.push.apple.com/K']);
  });

  it('準備OKを知らせるのは、相手が準備OKにした通知がオンで、通知するリストのときだけ。失敗しても投げない', async () => {
    const { service, relay, logger } = setup();
    const off = AdviceSettings.defaults();
    const on = off.withNotificationList('list-1', true, null, now);
    await service.announceReady('list-1', off);
    await service.announceReady('list-2', on);
    await service.announceReady('list-1', on.withNotification({ partnerReady: false }, null, now));
    expect(relay!.ready).toEqual([]);
    await service.announceReady('list-1', on);
    expect(relay!.ready).toEqual(['list-1']);
    relay!.fail = true;
    await expect(service.announceReady('list-1', on)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
    await expect(setup(null).service.announceReady('list-1', on)).resolves.toBeUndefined();
  });
});
