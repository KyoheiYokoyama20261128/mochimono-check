import { describe, expect, it, vi } from 'vitest';
import { buildGeminiBody, callGemini, generateContentUrl, UpstreamError, type GeminiRequest } from './gemini';
import { geminiResponse, SECRET } from './testing';

const req: GeminiRequest = {
  apiKey: SECRET,
  model: 'gemini-2.5-flash',
  systemInstruction: '指示',
  parts: [{ text: '入力' }],
  responseSchema: { type: 'OBJECT' },
  temperature: 0.3,
  maxOutputTokens: 400,
  timeoutMs: 1000,
};

describe('callGemini', () => {
  it('API キーはヘッダーだけで送り、URL・本文には入れない', async () => {
    const fetch = vi.fn(async () => geminiResponse({ ok: true }));
    expect(await callGemini(req, fetch)).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(url).not.toContain(SECRET);
    expect(String(init.body)).not.toContain(SECRET);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(SECRET);
  });

  it('本文は JSON 出力・responseSchema・温度・上限。flash は考える時間 0', () => {
    expect(buildGeminiBody(req)).toEqual({
      systemInstruction: { parts: [{ text: '指示' }] },
      contents: [{ role: 'user', parts: [{ text: '入力' }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT' },
        temperature: 0.3,
        maxOutputTokens: 400,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    expect((buildGeminiBody({ ...req, model: 'gemini-2.5-pro' }) as { generationConfig: object }).generationConfig).not.toHaveProperty('thinkingConfig');
    expect(generateContentUrl('a/b')).toContain('a%2Fb');
  });

  it.each<[string, () => Promise<Response>]>([
    ['HTTP エラー', async () => new Response('{"error":{"message":"API key not valid"}}', { status: 400 })],
    ['JSON でない応答', async () => new Response('oops', { status: 200 })],
    ['候補なし', async () => new Response('{"candidates":[]}', { status: 200 })],
    ['途中で切れた', async () => geminiResponse({ a: 1 }, 'MAX_TOKENS')],
    ['文が JSON でない', async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '晴れです' }] } }] }))],
    ['通信エラー', async () => Promise.reject(new TypeError('network'))],
  ])('%s は UpstreamError（Gemini のエラー本文を持たない）', async (_, impl) => {
    const error = await callGemini(req, impl).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect((error as Error).message).toBe('upstream_error');
  });

  it('時間切れで中断する', async () => {
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    await expect(callGemini({ ...req, timeoutMs: 10 }, fetch)).rejects.toBeInstanceOf(UpstreamError);
  });
});
