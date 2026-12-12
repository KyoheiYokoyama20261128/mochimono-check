import { parsePushConfigResponse, parsePushSendResponse } from '../../../contract/push';
import { PushTestError, type PushRelay } from '../../application/push/PushService';
import { RelayCallError, type RelayClient } from '../relay/RelayClient';

/** 中継サーバーの待ち時間（通知の端点はどれも軽い） */
export const PUSH_RELAY_TIMEOUT_MS = 10_000;

/** ログインのアクセストークン（ログインしていなければ null） */
export type AccessTokenProvider = () => Promise<string | null>;

export class NotSignedInError extends Error {
  constructor() {
    super('ログインしていません');
    this.name = 'NotSignedInError';
  }
}

/** 試しに送るの失敗を、画面に出す PushTestError にする（429 は上限、401 はログインを確かめられない） */
function pushTestErrorOf(e: unknown): unknown {
  if (e instanceof NotSignedInError) return new PushTestError('signedOut', null, { cause: e });
  if (!(e instanceof RelayCallError)) return e;
  if (e.reason === 'limit') return new PushTestError('limit', e.detail, { cause: e });
  if (e.status === 401) return new PushTestError('signedOut', e.detail, { cause: e });
  return new PushTestError('unavailable', e.detail, { cause: e });
}

/** 中継サーバーの通知の端点（/v1/push/*。design.md 5.17） */
export class RelayPushApi implements PushRelay {
  constructor(
    private readonly client: RelayClient,
    private readonly token: AccessTokenProvider,
  ) {}

  /** 中継サーバーに鍵が無い（not_configured）なら null */
  async publicKey(): Promise<string | null> {
    let raw: unknown;
    try {
      raw = await this.client.post('/v1/push/config', {}, PUSH_RELAY_TIMEOUT_MS);
    } catch (e) {
      if (e instanceof RelayCallError && e.detail === 'not_configured') return null;
      throw e;
    }
    const parsed = parsePushConfigResponse(raw);
    if (parsed === null) throw new RelayCallError('unavailable', 200, undefined, 'bad_response');
    return parsed.publicKey;
  }

  async announceReady(checklistId: string): Promise<void> {
    await this.client.post('/v1/push/ready', { checklistId }, PUSH_RELAY_TIMEOUT_MS, undefined, await this.requireToken());
  }

  /** 失敗は PushTestError（文に原因の印が付き、画面にそのまま出る） */
  async sendTest(endpoint: string): Promise<number> {
    let raw: unknown;
    try {
      raw = await this.client.post('/v1/push/test', { endpoint }, PUSH_RELAY_TIMEOUT_MS, undefined, await this.requireToken());
    } catch (e) {
      throw pushTestErrorOf(e);
    }
    const parsed = parsePushSendResponse(raw);
    if (parsed === null) throw new PushTestError('unavailable', 'bad_response');
    return parsed.sent;
  }

  private async requireToken(): Promise<string> {
    const token = await this.token();
    if (token === null || token === '') throw new NotSignedInError();
    return token;
  }
}
