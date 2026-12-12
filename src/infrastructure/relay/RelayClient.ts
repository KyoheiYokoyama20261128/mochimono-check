/** 中継サーバーの呼び出しの失敗の理由（design-advice.md 3.2） */
export type RelayFailure = 'invalid' | 'tooLarge' | 'limit' | 'unavailable';

import { relayErrorDetail } from '../../../contract/relay';

export class RelayCallError extends Error {
  constructor(
    readonly reason: RelayFailure,
    readonly status: number | null,
    options?: { cause?: unknown },
    /** 原因の短い印（中継サーバーの gemini_404 など、または timeout・network・relay_502）。画面に小さく出す */
    readonly detail: string | null = null,
  ) {
    super(`relay ${reason}${status === null ? '' : ` (${status})`}`, options);
    this.name = 'RelayCallError';
  }
}

/** HTTP ステータス → 理由。400→invalid、413→tooLarge、429→limit、その他→unavailable */
export function relayFailureOf(status: number): RelayFailure {
  if (status === 400) return 'invalid';
  if (status === 413) return 'tooLarge';
  if (status === 429) return 'limit';
  return 'unavailable';
}

/** 中継サーバーの端点（design-advice.md 3章。/v1/push/* は design.md 5.17） */
export type RelayPath = '/v1/advice' | '/v1/extract' | '/v1/items' | '/v1/push/config' | '/v1/push/ready' | '/v1/push/test';

export interface RelayClientOptions {
  /** 中継サーバーの URL（末尾の / なし。VITE_ADVICE_RELAY_URL） */
  baseUrl: string;
  /** 既定は globalThis.fetch（テストでは偽物を渡す） */
  fetch?: typeof fetch;
}

/**
 * 中継サーバーへの POST（JSON）。時間切れ・通信エラー・JSON でない応答は unavailable。
 * 呼び出し元の signal で中止されたら AbortError をそのまま投げる（失敗として扱わない）
 */
export class RelayClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: RelayClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/u, '');
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  /** token はログインのアクセストークン（/v1/push/ready・test。Authorization: Bearer で送る） */
  async post(path: RelayPath, body: unknown, timeoutMs: number, signal?: AbortSignal, token?: string): Promise<unknown> {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      let res: Response;
      try {
        res = await this.fetchFn(`${this.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token !== undefined ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(body),
          signal: controller.signal,
          credentials: 'omit',
          // 送る中身（登録情報）を Referer などで外に出さない
          referrerPolicy: 'no-referrer',
        });
      } catch (e) {
        signal?.throwIfAborted();
        throw new RelayCallError('unavailable', null, { cause: e }, controller.signal.aborted ? 'timeout' : 'network');
      }
      if (!res.ok) {
        const detail = relayErrorDetail(await res.json().catch(() => null)) ?? `relay_${res.status}`;
        throw new RelayCallError(relayFailureOf(res.status), res.status, undefined, detail);
      }
      try {
        return (await res.json()) as unknown;
      } catch (e) {
        signal?.throwIfAborted();
        throw new RelayCallError('unavailable', res.status, { cause: e }, 'bad_response');
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}
