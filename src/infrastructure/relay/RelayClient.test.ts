import { describe, expect, it, vi } from 'vitest';
import { RelayCallError, RelayClient, relayFailureOf } from './RelayClient';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('RelayClient', () => {
  it('JSON を POST して応答の JSON を返す（末尾の / を除く・Cookie を送らない）', async () => {
    const fetch = vi.fn(async () => json(200, { ok: true }));
    const client = new RelayClient({ baseUrl: 'https://relay.example/', fetch });
    expect(await client.post('/v1/advice', { a: 1 }, 1000)).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://relay.example/v1/advice');
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}', credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it.each([
    [400, 'invalid'],
    [403, 'unavailable'],
    [404, 'unavailable'],
    [413, 'tooLarge'],
    [429, 'limit'],
    [500, 'unavailable'],
    [502, 'unavailable'],
  ] as const)('HTTP %i は %s', async (status, reason) => {
    expect(relayFailureOf(status)).toBe(reason);
    const client = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => json(status, { error: { code: 'x', message: 'y' } }) });
    await expect(client.post('/v1/extract', {}, 1000)).rejects.toMatchObject({ reason, status, detail: `relay_${status}` });
  });

  it('エラー応答に原因の印があれば受け取る（形が違えば使わない）', async () => {
    const withDetail = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => json(502, { error: { code: 'upstream_error', message: 'x', detail: 'gemini_404' } }) });
    await expect(withDetail.post('/v1/extract', {}, 1000)).rejects.toMatchObject({ reason: 'unavailable', status: 502, detail: 'gemini_404' });
    const odd = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => json(502, { error: { code: 'x', message: 'y', detail: 'API key <b>' } }) });
    await expect(odd.post('/v1/extract', {}, 1000)).rejects.toMatchObject({ detail: 'relay_502' });
    const html = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => new Response('<html>', { status: 503 }) });
    await expect(html.post('/v1/extract', {}, 1000)).rejects.toMatchObject({ detail: 'relay_503' });
  });

  it('通信エラー・JSON でない応答は unavailable', async () => {
    const offline = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
    await expect(offline.post('/v1/advice', {}, 1000)).rejects.toMatchObject({ reason: 'unavailable', status: null, detail: 'network' });
    const html = new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => new Response('<html>', { status: 200 }) });
    await expect(html.post('/v1/advice', {}, 1000)).rejects.toBeInstanceOf(RelayCallError);
    await expect(html.post('/v1/advice', {}, 1000)).rejects.toMatchObject({ detail: 'bad_response' });
  });

  const hanging = vi.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
  );

  it('時間切れは unavailable', async () => {
    const client = new RelayClient({ baseUrl: 'https://relay.example', fetch: hanging });
    await expect(client.post('/v1/advice', {}, 10)).rejects.toMatchObject({ reason: 'unavailable', detail: 'timeout' });
  });

  it('呼び出し元が中止したら AbortError（失敗にしない）', async () => {
    const client = new RelayClient({ baseUrl: 'https://relay.example', fetch: hanging });
    const controller = new AbortController();
    const p = client.post('/v1/extract', {}, 60_000, controller.signal);
    controller.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    const already = new AbortController();
    already.abort();
    await expect(client.post('/v1/extract', {}, 1000, already.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
