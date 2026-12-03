import { describe, expect, it, vi } from 'vitest';
import { buildGeminiBody, callGemini, generateContentUrl, thinkingConfigFor, UpstreamError, type GeminiRequest } from './gemini';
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
  });

  it('考える量: 2.x の flash は 0、2.x のそれ以外は指定なし、3 以降・別名は low', () => {
    expect(thinkingConfigFor('gemini-2.5-flash')).toEqual({ thinkingConfig: { thinkingBudget: 0 } });
    expect(thinkingConfigFor('gemini-2.5-flash-lite')).toEqual({ thinkingConfig: { thinkingBudget: 0 } });
    expect(thinkingConfigFor('gemini-2.5-pro')).toEqual({});
    expect(thinkingConfigFor('gemini-flash-latest')).toEqual({ thinkingConfig: { thinkingLevel: 'low' } });
    expect(thinkingConfigFor('gemini-3.5-flash')).toEqual({ thinkingConfig: { thinkingLevel: 'low' } });
    expect(generateContentUrl('a/b')).toContain('a%2Fb');
  });

  it.each<[string, () => Promise<Response>, object]>([
    ['HTTP エラー', async () => new Response('{"error":{"message":"API key not valid"}}', { status: 400 }), { upstreamStatus: 400, reason: 'http', finishReason: null }],
    ['JSON でない応答', async () => new Response('oops', { status: 200 }), { upstreamStatus: 200, reason: 'not_json', finishReason: null }],
    ['候補なし', async () => new Response('{"candidates":[]}', { status: 200 }), { reason: 'no_text', finishReason: 'NO_CANDIDATES' }],
    ['ブロックされた', async () => new Response('{"promptFeedback":{"blockReason":"SAFETY"}}', { status: 200 }), { reason: 'no_text', finishReason: 'BLOCKED_SAFETY' }],
    ['途中で切れた', async () => geminiResponse({ a: 1 }, 'MAX_TOKENS'), { reason: 'no_text', finishReason: 'MAX_TOKENS' }],
    ['文が JSON でない', async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '晴れです' }] } }] })), { reason: 'text_not_json', finishReason: null }],
    ['通信エラー', async () => Promise.reject(new TypeError('network')), { upstreamStatus: null, reason: 'network' }],
  ])('%s は UpstreamError（Gemini のエラー本文を持たず、理由の種類だけ）', async (_, impl, log) => {
    const error = await callGemini(req, impl).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect((error as Error).message).toBe('upstream_error');
    expect((error as UpstreamError).toLog()).toMatchObject(log);
    expect(JSON.stringify((error as UpstreamError).toLog())).not.toContain('not valid');
  });

  it('応答に付ける原因の印は状態番号・種類だけ', () => {
    expect(new UpstreamError(404, 'http').toDetail()).toBe('gemini_404');
    expect(new UpstreamError(null, 'timeout').toDetail()).toBe('gemini_timeout');
    expect(new UpstreamError(200, 'no_text', 'MAX_TOKENS').toDetail()).toBe('gemini_max_tokens');
    expect(new UpstreamError(200, 'text_not_json').toDetail()).toBe('gemini_text_not_json');
  });

  it('時間切れで中断する', async () => {
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const error = await callGemini({ ...req, timeoutMs: 10 }, fetch).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect((error as UpstreamError).reason).toBe('timeout');
  });
});
