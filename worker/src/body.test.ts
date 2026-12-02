import { describe, expect, it } from 'vitest';
import { readJsonBody } from './body';

function post(body: BodyInit | null, headers: Record<string, string> = { 'Content-Type': 'application/json' }) {
  return new Request('https://relay.test/v1/advice', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
}

describe('readJsonBody', () => {
  it('JSON を読む', async () => {
    expect(await readJsonBody(post('{"a":1}'), 100)).toEqual({ ok: true, value: { a: 1 } });
    expect(await readJsonBody(post('{"a":1}', { 'Content-Type': 'application/json; charset=utf-8' }), 100)).toEqual({ ok: true, value: { a: 1 } });
  });

  it('Content-Type が JSON でない・JSON でない本文・本文なしは bad_request', async () => {
    expect(await readJsonBody(post('{"a":1}', { 'Content-Type': 'text/plain' }), 100)).toEqual({ ok: false, reason: 'bad_request' });
    expect(await readJsonBody(post('{a:1}'), 100)).toEqual({ ok: false, reason: 'bad_request' });
    expect(await readJsonBody(post(null), 100)).toEqual({ ok: false, reason: 'bad_request' });
  });

  it('Content-Length が上限を超えたら読まずに too_large', async () => {
    const req = post('{}', { 'Content-Type': 'application/json', 'Content-Length': '1000' });
    expect(await readJsonBody(req, 100)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('Content-Length が無くても読みながら上限で打ち切る', async () => {
    const big = JSON.stringify({ text: 'a'.repeat(500) });
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    expect(await readJsonBody(post(stream), 100)).toEqual({ ok: false, reason: 'too_large' });
  });
});
