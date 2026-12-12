import { PushService, type PushGateway, type PushSubscriptionRegistry } from './application/push/PushService';
import { isRelayUrl } from './compositionAdvice';
import { BrowserPushGateway } from './infrastructure/push/BrowserPushGateway';
import { RelayPushApi, type AccessTokenProvider } from './infrastructure/push/RelayPushApi';
import { generateVapidKeyPair } from './infrastructure/push/vapidKeys';
import { RelayClient } from './infrastructure/relay/RelayClient';

export interface PushServiceOptions {
  /** 中継サーバーの URL（VITE_ADVICE_RELAY_URL）。無ければ通知は使えない（noRelay） */
  relayUrl: string | undefined;
  /** ログインのアクセストークン（ready・test に付ける） */
  token: AccessTokenProvider;
  registry: PushSubscriptionRegistry;
  /** 既定はブラウザの Notification・PushManager（テストでは偽物） */
  gateway?: PushGateway;
}

/** 通知（design.md 5.17）の組み立て。共有モードだけで使う */
export function createPushService(options: PushServiceOptions): PushService {
  const url = options.relayUrl?.trim() ?? '';
  const relay = url !== '' && isRelayUrl(url) ? new RelayPushApi(new RelayClient({ baseUrl: url }), options.token) : null;
  return new PushService({
    gateway: options.gateway ?? new BrowserPushGateway(),
    relay,
    registry: options.registry,
    generateKeys: typeof globalThis.crypto?.subtle === 'undefined' ? undefined : () => generateVapidKeyPair(),
  });
}
