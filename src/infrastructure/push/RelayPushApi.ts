import { parsePushConfigResponse, parsePushSendResponse } from '../../../contract/push';
import type { PushRelay } from '../../application/push/PushService';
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

  async sendTest(endpoint: string): Promise<number> {
    const raw = await this.client.post('/v1/push/test', { endpoint }, PUSH_RELAY_TIMEOUT_MS, undefined, await this.requireToken());
    const parsed = parsePushSendResponse(raw);
    if (parsed === null) throw new RelayCallError('unavailable', 200, undefined, 'bad_response');
    return parsed.sent;
  }

  private async requireToken(): Promise<string> {
    const token = await this.token();
    if (token === null || token === '') throw new NotSignedInError();
    return token;
  }
}
