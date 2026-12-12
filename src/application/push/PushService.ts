import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { UserFacingError } from '../errors';

/** 端末の通知の許可（Notification.permission と同じ） */
export type PushPermission = 'default' | 'granted' | 'denied';

/**
 * この端末で通知を使えるか（design.md 5.17）。
 * - needsHomeScreen: iPhone の Safari で開いている（ホーム画面に追加したアプリでだけ使える）
 * - unsupported: ブラウザが通知（Service Worker・Push）に対応していない
 */
export type PushSupport = 'supported' | 'needsHomeScreen' | 'unsupported';

/** 端末の購読（Web Push の送り先と、中身を暗号化するための端末の鍵。どれも base64url） */
export interface PushSubscriptionInfo {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** 購読したときの VAPID の公開鍵（分からなければ null） */
  applicationServerKey: string | null;
}

/** 端末の通知の部品（ブラウザの Notification・PushManager。テストでは偽物） */
export interface PushGateway {
  support(): PushSupport;
  permission(): PushPermission;
  /** 通知の許可を求める（タップの中で最初に呼ぶ。iPhone はタップの中でないと聞かない） */
  requestPermission(): Promise<PushPermission>;
  current(): Promise<PushSubscriptionInfo | null>;
  subscribe(publicKey: string): Promise<PushSubscriptionInfo>;
  unsubscribe(): Promise<void>;
}

/** 中継サーバーの通知の端点（/v1/push/*）。ready・test はログインのトークンを付けて呼ぶ */
export interface PushRelay {
  /** VAPID の公開鍵。中継サーバーに鍵が無ければ null（通知の準備ができていない） */
  publicKey(): Promise<string | null>;
  announceReady(checklistId: string): Promise<void>;
  /** この端末に試しに送る。送った数 */
  sendTest(endpoint: string): Promise<number>;
}

/** 端末の購読の保存（Supabase の save_push_subscription / delete_push_subscription） */
export interface PushSubscriptionRegistry {
  save(subscription: PushSubscriptionInfo): Promise<void>;
  remove(endpoint: string): Promise<void>;
}

/** 設定する人向けの鍵の組（端末の中で作る。どこにも送らない） */
export interface VapidKeyPair {
  /** 中継サーバーのシークレット VAPID_PRIVATE_KEY に登録する値（JWK の JSON） */
  privateJwk: string;
  publicKey: string;
}

/**
 * この端末の状態（設定の画面の「この端末」）。
 * - noRelay: 中継サーバーの URL が無いビルド
 * - notConfigured: 中継サーバーに通知の鍵が無い
 * - unreachable: 中継サーバーに届かない（オフラインなど）
 */
export type PushDeviceStatus =
  | { kind: 'needsHomeScreen' | 'unsupported' | 'noRelay' | 'notConfigured' | 'unreachable' }
  | { kind: 'ready'; permission: PushPermission; subscribed: boolean };

export type EnableResult = 'enabled' | 'denied' | 'dismissed';

export interface PushServiceDeps {
  gateway: PushGateway;
  /** 中継サーバーの URL が無いビルドは null */
  relay: PushRelay | null;
  registry: PushSubscriptionRegistry;
  generateKeys?: () => Promise<VapidKeyPair>;
  logger?: Pick<Console, 'warn'>;
}

export class PushNotAvailableError extends Error {
  constructor() {
    super('この端末では通知を使えません');
    this.name = 'PushNotAvailableError';
  }
}

/** 試しに送るが失敗した理由（design.md 5.17）。limit は1日の上限、signedOut はログインを確かめられない */
export type PushTestFailure = 'limit' | 'signedOut' | 'unavailable';

/**
 * 試しに送れなかった。文は画面にそのまま出す。原因の短い印（supabase_403・push_403_BadJwtToken など）を後ろに付け、
 * 中継サーバーのログを見なくても原因を見分けられるようにする
 */
export class PushTestError extends UserFacingError {
  constructor(
    readonly reason: PushTestFailure,
    /** 原因の短い印（中継サーバーの detail、または timeout・relay_502 など） */
    readonly detail: string | null = null,
    options?: { cause?: unknown },
  ) {
    super(pushTestMessage(reason, detail), options);
  }
}

function pushTestMessage(reason: PushTestFailure, detail: string | null): string {
  const cause = detail === null ? '' : `（原因: ${detail}）`;
  switch (reason) {
    case 'limit':
      return '今日は通知を送れる回数を使い切りました。明日またお試しください。';
    case 'signedOut':
      return `ログインを確かめられませんでした。ログアウトして、もう一度ログインしてください。${cause}`;
    case 'unavailable':
      return `試しの通知を送れませんでした。${cause}`;
  }
}

/**
 * 端末ごとの通知の受け取り（design.md 5.17）。購読するか・試しに送る・相手に準備OKを知らせる。
 * 何を通知するか（リスト・種類）は世帯の設定（AdviceSettings.notification）
 */
export class PushService {
  private key: string | null = null;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(private readonly deps: PushServiceDeps) {
    this.logger = deps.logger ?? console;
  }

  /** 中継サーバーの鍵を作る部品があるか（設定する人向けの［通知の鍵を作る］） */
  get canGenerateKeys(): boolean {
    return this.deps.generateKeys !== undefined;
  }

  async status(): Promise<PushDeviceStatus> {
    const support = this.deps.gateway.support();
    if (support !== 'supported') return { kind: support };
    if (this.deps.relay === null) return { kind: 'noRelay' };
    let key: string | null;
    try {
      key = await this.publicKey();
    } catch {
      return { kind: 'unreachable' };
    }
    if (key === null) return { kind: 'notConfigured' };
    const permission = this.deps.gateway.permission();
    const sub = permission === 'granted' ? await this.deps.gateway.current().catch(() => null) : null;
    return { kind: 'ready', permission, subscribed: sub !== null && sameKey(sub, key) };
  }

  /**
   * この端末で受け取る。タップの中で呼ぶ（最初に許可を求める。公開鍵は status() で先に読んでおく）。
   * 許可されなければ denied（拒否）・dismissed（決めずに閉じた）
   */
  async enable(): Promise<EnableResult> {
    const { gateway, registry } = this.deps;
    if (gateway.support() !== 'supported' || this.deps.relay === null) throw new PushNotAvailableError();
    const permission = await gateway.requestPermission();
    if (permission === 'denied') return 'denied';
    if (permission !== 'granted') return 'dismissed';
    const key = await this.publicKey();
    if (key === null) throw new PushNotAvailableError();
    const sub = await this.subscribeWith(key);
    await registry.save(sub);
    return 'enabled';
  }

  /** この端末で受け取らない（サーバーの記録を消せなくても、端末の購読はやめる。残った記録は送るときに消える） */
  async disable(): Promise<void> {
    const sub = await this.deps.gateway.current().catch(() => null);
    if (sub === null) return;
    await this.deps.registry.remove(sub.endpoint).catch((e: unknown) => this.logger.warn('[mochimono-check] 通知の購読の記録を消せませんでした', e));
    await this.deps.gateway.unsubscribe();
  }

  /**
   * 起動したとき（共有モードで世帯が決まったあと）に呼ぶ。購読していればサーバーの記録を新しくし、
   * 中継サーバーの鍵が変わっていたら購読し直す。失敗しても何もしない（次に起動したときにまたする）
   */
  async sync(): Promise<void> {
    try {
      const { gateway, registry } = this.deps;
      if (gateway.support() !== 'supported' || this.deps.relay === null || gateway.permission() !== 'granted') return;
      const sub = await gateway.current();
      if (sub === null) return;
      const key = await this.publicKey();
      if (key === null) return;
      await registry.save(sameKey(sub, key) ? sub : await this.subscribeWith(key));
    } catch (e) {
      this.logger.warn('[mochimono-check] 通知の購読を確かめられませんでした', e);
    }
  }

  /** この端末に試しに送る（送った数。購読していなければ PushNotAvailableError） */
  async sendTest(): Promise<number> {
    const sub = await this.deps.gateway.current();
    if (sub === null || this.deps.relay === null) throw new PushNotAvailableError();
    return this.deps.relay.sendTest(sub.endpoint);
  }

  /**
   * 自分のタップで準備OKになったときに呼ぶ（相手の端末に知らせる）。設定でオフ・通知しないリストなら何もしない。
   * 失敗しても何もしない（チェックは止めない。スタンプと同じ）
   */
  async announceReady(checklistId: string, settings: AdviceSettings): Promise<void> {
    const n = settings.notification;
    if (this.deps.relay === null || !n.partnerReady || !n.notifies(checklistId)) return;
    try {
      await this.deps.relay.announceReady(checklistId);
    } catch (e) {
      this.logger.warn('[mochimono-check] 準備OKを相手に知らせられませんでした', e);
    }
  }

  /** 設定する人向けに、中継サーバーの鍵の組を端末の中で作る */
  async generateKeys(): Promise<VapidKeyPair> {
    if (this.deps.generateKeys === undefined) throw new PushNotAvailableError();
    return this.deps.generateKeys();
  }

  private async publicKey(): Promise<string | null> {
    if (this.key !== null) return this.key;
    const key = (await this.deps.relay?.publicKey()) ?? null;
    this.key = key;
    return key;
  }

  /** 鍵が違う購読があればやめてから、この鍵で購読する */
  private async subscribeWith(key: string): Promise<PushSubscriptionInfo> {
    const { gateway } = this.deps;
    const current = await gateway.current();
    if (current !== null && sameKey(current, key)) return current;
    if (current !== null) await gateway.unsubscribe();
    return gateway.subscribe(key);
  }
}

/** 購読の鍵が key と同じか（分からないときは同じとみなす） */
function sameKey(sub: PushSubscriptionInfo, key: string): boolean {
  return sub.applicationServerKey === null || sub.applicationServerKey === key;
}
