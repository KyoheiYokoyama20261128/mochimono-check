import type { PushGateway, PushPermission, PushSubscriptionInfo, PushSupport } from '../../application/push/PushService';
import { fromBase64Url, toBase64Url } from './base64url';

/** ブラウザの PushSubscription のうち使う部分 */
interface SubscriptionLike {
  endpoint: string;
  options?: { applicationServerKey?: ArrayBuffer | null };
  getKey(name: 'p256dh' | 'auth'): ArrayBuffer | null;
  unsubscribe(): Promise<boolean>;
}

interface PushManagerLike {
  getSubscription(): Promise<SubscriptionLike | null>;
  subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<SubscriptionLike>;
}

/** ブラウザの部品（テストでは偽物を渡す） */
export interface PushBrowserEnv {
  /** Notification（無ければ null） */
  notification: { permission: string; requestPermission(): Promise<string> } | null;
  /** navigator.serviceWorker.getRegistration（Service Worker に対応していなければ null） */
  getRegistration: (() => Promise<{ pushManager?: PushManagerLike } | undefined>) | null;
  /** PushManager がある（iPhone はホーム画面に追加したアプリ・iOS 16.4 以降だけ） */
  hasPushManager: boolean;
  /** iPhone・iPad か */
  isIos: boolean;
  /** ホーム画面に追加したアプリとして開いているか */
  standalone: boolean;
}

export function browserPushEnv(): PushBrowserEnv {
  const w = typeof window === 'undefined' ? undefined : window;
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const sw = nav && 'serviceWorker' in nav ? nav.serviceWorker : undefined;
  const ua = nav?.userAgent ?? '';
  return {
    notification: w && 'Notification' in w ? (w.Notification as unknown as PushBrowserEnv['notification']) : null,
    getRegistration: sw ? () => sw.getRegistration() as unknown as Promise<{ pushManager?: PushManagerLike } | undefined> : null,
    hasPushManager: w !== undefined && 'PushManager' in w,
    // iPadOS は Mac と同じ名前を名乗るので、タッチの点数で見分ける
    isIos: /iPhone|iPad|iPod/u.test(ua) || (nav?.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1),
    standalone:
      (nav as { standalone?: boolean } | undefined)?.standalone === true || (w?.matchMedia?.('(display-mode: standalone)').matches ?? false),
  };
}

function toPermission(value: string): PushPermission {
  return value === 'granted' || value === 'denied' ? value : 'default';
}

function toInfo(sub: SubscriptionLike): PushSubscriptionInfo {
  const p256dh = sub.getKey('p256dh');
  const auth = sub.getKey('auth');
  if (p256dh === null || auth === null) throw new Error('通知の購読に鍵がありません');
  const serverKey = sub.options?.applicationServerKey ?? null;
  return {
    endpoint: sub.endpoint,
    p256dh: toBase64Url(p256dh),
    auth: toBase64Url(auth),
    applicationServerKey: serverKey === null ? null : toBase64Url(serverKey),
  };
}

/** ブラウザの Notification・PushManager（design.md 5.17） */
export class BrowserPushGateway implements PushGateway {
  constructor(private readonly env: PushBrowserEnv = browserPushEnv()) {}

  support(): PushSupport {
    const { env } = this;
    if (env.getRegistration !== null && env.hasPushManager && env.notification !== null) return 'supported';
    // iPhone の Safari（ホーム画面に追加していない）には PushManager が無い
    return env.isIos && !env.standalone ? 'needsHomeScreen' : 'unsupported';
  }

  permission(): PushPermission {
    return toPermission(this.env.notification?.permission ?? 'default');
  }

  async requestPermission(): Promise<PushPermission> {
    if (this.env.notification === null) return 'denied';
    return toPermission(await this.env.notification.requestPermission());
  }

  async current(): Promise<PushSubscriptionInfo | null> {
    const manager = await this.manager();
    const sub = manager === null ? null : await manager.getSubscription();
    return sub === null ? null : toInfo(sub);
  }

  async subscribe(publicKey: string): Promise<PushSubscriptionInfo> {
    const manager = await this.manager();
    if (manager === null) throw new Error('Service Worker が登録されていません');
    return toInfo(await manager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey) }));
  }

  async unsubscribe(): Promise<void> {
    const manager = await this.manager();
    const sub = manager === null ? null : await manager.getSubscription();
    if (sub !== null) await sub.unsubscribe();
  }

  /** 登録済みの Service Worker の PushManager（開発サーバーなど、登録が無ければ null） */
  private async manager(): Promise<PushManagerLike | null> {
    const reg = this.env.getRegistration === null ? undefined : await this.env.getRegistration();
    return reg?.pushManager ?? null;
  }
}
