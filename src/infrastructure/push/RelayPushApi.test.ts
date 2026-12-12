import { describe, expect, it } from 'vitest';
import { PushTestError } from '../../application/push/PushService';
import { UserFacingError } from '../../application/errors';
import { RelayCallError, RelayClient } from '../relay/RelayClient';
import { NotSignedInError, RelayPushApi } from './RelayPushApi';

const KEY = 'B' + 'a'.repeat(86);

function setup(respond: (path: string, init: RequestInit) => Response, token: string | null = 'tok-1') {
  const calls: { path: string; init: RequestInit }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push({ path, init: init ?? {} });
    return respond(path, init ?? {});
  }) as typeof globalThis.fetch;
  const api = new RelayPushApi(new RelayClient({ baseUrl: 'https://relay.example.workers.dev', fetch }), async () => token);
  return { api, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('RelayPushApi（design.md 5.17）', () => {
  it('公開鍵を読む。中継サーバーに鍵が無ければ null、ほかの失敗は投げる', async () => {
    expect(await setup(() => json(200, { publicKey: KEY })).api.publicKey()).toBe(KEY);
    const missing = setup(() => json(500, { error: { code: 'internal', message: 'x', detail: 'not_configured' } }));
    expect(await missing.api.publicKey()).toBeNull();
    await expect(setup(() => json(502, { error: { code: 'upstream_error', message: 'x' } })).api.publicKey()).rejects.toBeInstanceOf(
      RelayCallError,
    );
    await expect(setup(() => json(200, { publicKey: 'x' })).api.publicKey()).rejects.toBeInstanceOf(RelayCallError);
  });

  it('公開鍵にはトークンを付けない', async () => {
    const { api, calls } = setup(() => json(200, { publicKey: KEY }));
    await api.publicKey();
    expect(new Headers(calls[0]?.init.headers).get('Authorization')).toBeNull();
  });

  it('準備OK・試しに送るは、ログインのトークンを付けて送る', async () => {
    const { api, calls } = setup((path) => json(200, path === '/v1/push/test' ? { sent: 2 } : { sent: 1 }));
    await api.announceReady('c0000000-0000-4000-8000-000000000001');
    expect(await api.sendTest('https://web.push.apple.com/Q')).toBe(2);
    expect(calls.map((c) => c.path)).toEqual(['/v1/push/ready', '/v1/push/test']);
    expect(new Headers(calls[0]?.init.headers).get('Authorization')).toBe('Bearer tok-1');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ checklistId: 'c0000000-0000-4000-8000-000000000001' });
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({ endpoint: 'https://web.push.apple.com/Q' });
    expect(calls[0]?.init.credentials).toBe('omit');
  });

  it('試しに送るの失敗は、原因の印を付けた文（画面にそのまま出る）にする', async () => {
    const endpoint = 'https://web.push.apple.com/Q';
    const cases: [Response, PushTestError['reason'], string][] = [
      [
        json(502, { error: { code: 'upstream_error', message: 'x', detail: 'supabase_403' } }),
        'unavailable',
        '試しの通知を送れませんでした。（原因: supabase_403）',
      ],
      [
        json(502, { error: { code: 'upstream_error', message: 'x', detail: 'push_403_BadJwtToken' } }),
        'unavailable',
        '試しの通知を送れませんでした。（原因: push_403_BadJwtToken）',
      ],
      [json(500, { error: { code: 'internal', message: 'x' } }), 'unavailable', '試しの通知を送れませんでした。（原因: relay_500）'],
      [
        json(401, { error: { code: 'unauthorized', message: 'x', detail: 'no_household' } }),
        'signedOut',
        'ログインを確かめられませんでした。ログアウトして、もう一度ログインしてください。（原因: no_household）',
      ],
      [json(429, { error: { code: 'daily_limit', message: 'x' } }), 'limit', '今日は通知を送れる回数を使い切りました。明日またお試しください。'],
      [json(200, { sent: 'x' }), 'unavailable', '試しの通知を送れませんでした。（原因: bad_response）'],
    ];
    for (const [response, reason, text] of cases) {
      const error = await setup(() => response.clone()).api.sendTest(endpoint).catch((e: unknown) => e);
      // UserFacingError なので、画面（errorMessage）は文をそのまま出す
      expect(error).toBeInstanceOf(PushTestError);
      expect(error).toBeInstanceOf(UserFacingError);
      expect((error as PushTestError).reason).toBe(reason);
      expect((error as PushTestError).message).toBe(text);
    }
    const signedOut = await setup(() => json(200, { sent: 1 }), null).api.sendTest(endpoint).catch((e: unknown) => e);
    expect((signedOut as PushTestError).message).toBe('ログインを確かめられませんでした。ログアウトして、もう一度ログインしてください。');
  });

  it('ログインしていなければ送らない', async () => {
    const { api, calls } = setup(() => json(200, { sent: 1 }), null);
    await expect(api.announceReady('c0000000-0000-4000-8000-000000000001')).rejects.toBeInstanceOf(NotSignedInError);
    expect(calls).toHaveLength(0);
  });
});
