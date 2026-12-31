import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdviceRequestPayload } from '../../contract/relay';
import { counterKey } from './dailyLimit';
import { handle, type Deps } from './index';
import { FakeCounterStore, geminiResponse, ORIGIN, SECRET, testEnv } from './testing';

const NOW = new Date('2026-12-02T03:00:00Z');

const adviceBody = (): AdviceRequestPayload => ({
  date: '2026-12-03',
  weekday: '木',
  dayLabel: 'tomorrow',
  listName: '保育園',
  isDayOff: false,
  template: [{ id: 'note', label: 'ひとこと', instruction: '短く', maxLength: 100 }],
  audienceKeywords: [],
  weather: {
    summary: '晴れ',
    tempMax: 12,
    tempMin: 4,
    precipitationSum: 0,
    precipitationProbabilityMax: 10,
    windSpeedMax: 3,
    morning: null,
    evening: null,
  },
  entries: [{ heading: '', targets: [], content: '上履きを持ち帰ります', sourceTitle: '園だより' }],
  notices: [],
});

function setup(responses: Array<Response | Error> = []) {
  const env = testEnv();
  const logs: string[] = [];
  const fetch = vi.fn(async () => {
    const r = responses.shift();
    if (r === undefined) throw new Error('unexpected fetch');
    if (r instanceof Error) throw r;
    return r;
  });
  const sleeps: number[] = [];
  const deps: Deps = { fetch, now: () => NOW, log: (l) => logs.push(l), sleep: async (ms) => void sleeps.push(ms) };
  return { env, deps, fetch, logs, sleeps, counters: env.COUNTERS as FakeCounterStore };
}

function request(path: string, init: { method?: string; origin?: string | null; body?: unknown; contentType?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': init.contentType ?? 'application/json' };
  if (init.origin !== null) headers.Origin = init.origin ?? ORIGIN;
  const method = init.method ?? 'POST';
  const body = method === 'POST' || method === 'PUT' ? JSON.stringify(init.body ?? {}) : undefined;
  return new Request(`https://relay.test${path}`, { method, headers, body });
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe('オリジンと CORS', () => {
  it('許可されていないオリジン・Origin なしは 403 で CORS ヘッダーを返さない', async () => {
    const { env, deps, fetch } = setup();
    for (const origin of ['https://evil.example', null, 'https://example.github.io.evil.example']) {
      const res = await handle(request('/v1/advice', { origin, body: adviceBody() }), env, deps);
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe('forbidden_origin');
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('許可オリジンのプリフライトには CORS ヘッダーを返す', async () => {
    const { env, deps } = setup();
    const res = await handle(request('/v1/extract', { method: 'OPTIONS', origin: 'http://localhost:5173' }), env, deps);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, Authorization');
    expect(res.headers.get('Access-Control-Max-Age')).toBe('86400');
    expect(res.headers.get('Vary')).toBe('Origin');
  });

  it('知らないパスは 404、POST 以外は 405', async () => {
    const { env, deps } = setup();
    expect((await handle(request('/v1/other'), env, deps)).status).toBe(404);
    const res = await handle(request('/v1/advice', { method: 'GET' }), env, deps);
    expect(res.status).toBe(405);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
});

describe('POST /v1/advice', () => {
  it('Gemini の応答を検証して返し、回数を1つ使う', async () => {
    const { env, deps, fetch, counters } = setup([geminiResponse({ sections: { note: '  朝は冷えます。上履きを持ち帰る日です  ' }, relatedEntries: [0, 0, 5] })]);
    const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(await res.json()).toEqual({ sections: { note: '朝は冷えます。上履きを持ち帰る日です' }, relatedEntries: [0] });
    expect(counters.values.get(counterKey('advice', NOW))).toBe('1');
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.generationConfig.responseSchema.properties.sections.required).toEqual(['note']);
    expect(body.generationConfig.temperature).toBe(0.3);
    expect(body.generationConfig.maxOutputTokens).toBe(8_192);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual(adviceBody());
  });

  it('本文の形が違えば 400（回数を使わず Gemini も呼ばない）', async () => {
    const { env, deps, fetch, counters } = setup();
    const res = await handle(request('/v1/advice', { body: { ...adviceBody(), template: [] } }), env, deps);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('bad_request');
    expect(fetch).not.toHaveBeenCalled();
    expect(counters.values.size).toBe(0);
  });

  it('本文が 96KB を超えたら 413', async () => {
    const { env, deps } = setup();
    const res = await handle(request('/v1/advice', { body: { ...adviceBody(), pad: 'a'.repeat(97 * 1024) } }), env, deps);
    expect(res.status).toBe(413);
    expect(await errorCode(res)).toBe('too_large');
  });

  it('1日の上限に達したら 429', async () => {
    const { env, deps, counters, fetch } = setup();
    counters.values.set(counterKey('advice', NOW), '3');
    const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe('daily_limit');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['欄が足りない', { sections: {}, relatedEntries: [] }],
    ['長すぎる', { sections: { note: 'あ'.repeat(101) }, relatedEntries: [] }],
    ['改行を含む', { sections: { note: '一行目\n二行目' }, relatedEntries: [] }],
  ])('Gemini の応答が不正（%s）なら 502', async (_, value) => {
    const { env, deps } = setup([geminiResponse(value)]);
    const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe('upstream_error');
  });

  it('Gemini のエラーは 502 で、エラー本文・API キーを応答とログに出さない', async () => {
    const leak = `API key ${SECRET} not valid`;
    const { env, deps, logs } = setup([new Response(JSON.stringify({ error: { message: leak } }), { status: 400 })]);
    const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('not valid');
    expect(logs.join('\n')).not.toContain(SECRET);
    expect(logs.join('\n')).not.toContain('not valid');
    // 原因を調べられるよう、状態番号と理由の種類だけはログに残す
    expect(logs[0]).toBe(JSON.stringify({ endpoint: 'advice', upstreamStatus: 400, reason: 'http', finishReason: null }));
    // 応答には原因の印（状態番号）だけを付ける
    expect(JSON.parse(text)).toEqual({ error: { code: 'upstream_error', message: 'AI の応答を得られませんでした', detail: 'gemini_400' } });
  });

  it('Gemini の応答が途中で切れたら、finishReason の種類だけをログに残す', async () => {
    const { env, deps, logs } = setup([geminiResponse({ sections: { note: '上履き' } }, 'MAX_TOKENS')]);
    const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(res.status).toBe(502);
    expect(logs[0]).toBe(JSON.stringify({ endpoint: 'advice', upstreamStatus: 200, reason: 'no_text', finishReason: 'MAX_TOKENS' }));
    expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('gemini_max_tokens');
    expect(logs.join('\n')).not.toContain('上履き');
  });

  it('API キーが未設定なら 500（Gemini を呼ばない）', async () => {
    const { deps, fetch, logs } = setup();
    const res = await handle(request('/v1/advice', { body: adviceBody() }), testEnv({ GEMINI_API_KEY: '' }), deps);
    expect(res.status).toBe(500);
    expect(fetch).not.toHaveBeenCalled();
    expect(logs[0]).toBe(JSON.stringify({ endpoint: 'advice', relayError: 'internal', detail: 'not_configured' }));
    expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('not_configured');
  });

  it('成功したときのログは端点・メソッド・ステータスだけで、中身を出さない', async () => {
    const { env, deps, logs } = setup([geminiResponse({ sections: { note: '上履きを持ち帰る日です' }, relatedEntries: [0] })]);
    await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
    expect(logs).toEqual([JSON.stringify({ endpoint: 'advice', method: 'POST', status: 200 })]);
  });

  describe('アドバイスは最初から軽いモデル。遅い・混雑ならもう一度', () => {
    const ok = () => geminiResponse({ sections: { note: '上履きを持ち帰る日です' }, relatedEntries: [0] });
    const modelsOf = (fetch: ReturnType<typeof setup>['fetch']) =>
      (fetch.mock.calls as unknown as [string][]).map(([url]) => url.split('/models/')[1]?.split(':')[0]);

    it('軽いモデルで頼み、10秒で答えが無ければ打ち切って、すぐもう一度頼む', async () => {
      vi.useFakeTimers({ now: NOW });
      try {
        const { deps, logs, sleeps } = setup();
        const env = testEnv({ GEMINI_FALLBACK_MODEL: 'gemini-flash-lite-latest' });
        const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
          if (fetch.mock.calls.length === 1) {
            // 1回目は打ち切られるまで答えない
            return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
          }
          return ok();
        });
        const pending = handle(request('/v1/advice', { body: adviceBody() }), env, { ...deps, fetch });
        await vi.advanceTimersByTimeAsync(9_999);
        expect(fetch).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        const res = await pending;
        expect(res.status).toBe(200);
        expect(modelsOf(fetch as never)).toEqual(['gemini-flash-lite-latest', 'gemini-flash-lite-latest']);
        expect(sleeps).toEqual([]);
        expect(logs[0]).toBe(
          JSON.stringify({ endpoint: 'advice', retry: 1, upstreamStatus: null, reason: 'timeout', finishReason: null, nextModel: 'same' }),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('混雑（503）なら待たずにもう一度。2回ともだめなら 502（3回目は無い）', async () => {
      const { deps, fetch, sleeps } = setup([new Response('{}', { status: 503 }), new Response('{}', { status: 503 })]);
      const env = testEnv({ GEMINI_FALLBACK_MODEL: 'gemini-flash-lite-latest' });
      const res = await handle(request('/v1/advice', { body: adviceBody() }), env, deps);
      expect(res.status).toBe(502);
      expect(modelsOf(fetch)).toEqual(['gemini-flash-lite-latest', 'gemini-flash-lite-latest']);
      expect(sleeps).toEqual([]);
    });

    it('軽いモデルの設定が無ければ GEMINI_MODEL を使う', async () => {
      const { env, deps, fetch } = setup([new Response('{}', { status: 503 }), ok()]);
      expect((await handle(request('/v1/advice', { body: adviceBody() }), env, deps)).status).toBe(200);
      expect(modelsOf(fetch)).toEqual(['gemini-flash-latest', 'gemini-flash-latest']);
    });
  });
});

describe('POST /v1/extract', () => {
  const textBody = { title: '12月の園だより', period: { from: '2026-12', to: '2026-12' }, text: '12/2 上履きを持ち帰ります', images: null };

  it('文字を送って読み取り結果を返す。題名が空なら入力の題名', async () => {
    const extracted = { title: '', entries: [{ month: 12, day: 2, heading: '', targets: ['幼児'], content: '上履きを持ち帰ります' }], notes: null };
    const { env, deps, fetch } = setup([geminiResponse(extracted)]);
    const res = await handle(request('/v1/extract', { body: textBody }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...extracted, title: '12月の園だより' });
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts).toEqual([{ text: textBody.text }]);
    expect(body.systemInstruction.parts[0].text).toContain('12月の園だより、対象期間 2026年12月〜2026年12月');
  });

  it('画像は inline_data で送る', async () => {
    const { env, deps, fetch } = setup([geminiResponse({ title: '献立表', entries: [], notes: '読めない部分があります' })]);
    const images = [
      { mimeType: 'image/jpeg', data: 'QUJD' },
      { mimeType: 'image/png', data: 'REVG' },
    ];
    const res = await handle(request('/v1/extract', { body: { ...textBody, text: null, images } }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ title: '献立表', entries: [], notes: '読めない部分があります' });
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts).toEqual([
      { inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } },
      { inline_data: { mime_type: 'image/png', data: 'REVG' } },
    ]);
  });

  it('上限は端点ごと（読み取りは2回まで）', async () => {
    const ok = () => geminiResponse({ title: 't', entries: [], notes: null });
    const { env, deps } = setup([ok(), ok()]);
    expect((await handle(request('/v1/extract', { body: textBody }), env, deps)).status).toBe(200);
    expect((await handle(request('/v1/extract', { body: textBody }), env, deps)).status).toBe(200);
    expect((await handle(request('/v1/extract', { body: textBody }), env, deps)).status).toBe(429);
  });

  it('文字のある PDF は文字とページ画像の両方を送る（文字が先）。指示で画像の使い方を伝える', async () => {
    const { env, deps, fetch } = setup([geminiResponse({ title: '年間行事予定', entries: [], notes: null })]);
    const res = await handle(request('/v1/extract', { body: { ...textBody, images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] } }), env, deps);
    expect(res.status).toBe(200);
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts).toEqual([{ text: textBody.text }, { inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } }]);
    expect(body.systemInstruction.parts[0].text).toContain('どのマス・どの日付に書かれているかは、画像で確かめて');
  });

  it('文字も画像も無いもの・Content-Type が JSON でないものは 400', async () => {
    const { env, deps } = setup();
    expect((await handle(request('/v1/extract', { body: { ...textBody, text: null } }), env, deps)).status).toBe(400);
    expect((await handle(request('/v1/extract', { body: textBody, contentType: 'text/plain' }), env, deps)).status).toBe(400);
  });

  it('Gemini が混雑（503）なら少し待ってやり直す', async () => {
    const extracted = { title: '園だより', entries: [], notes: null };
    const { env, deps, fetch, logs, sleeps } = setup([new Response('{}', { status: 503 }), geminiResponse(extracted)]);
    const res = await handle(request('/v1/extract', { body: textBody }), env, deps);
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1_000]);
    expect(logs[0]).toBe(JSON.stringify({ endpoint: 'extract', retry: 1, upstreamStatus: 503, reason: 'http', finishReason: null, nextModel: 'same' }));
  });

  it('2回続けて混雑なら、3回目は予備のモデルで試す。それでもだめなら 502（原因の印は最後の失敗）', async () => {
    const { deps, fetch, logs, sleeps } = setup([new Response('{}', { status: 503 }), new Response('{}', { status: 503 }), new Response('{}', { status: 500 })]);
    const env = testEnv({ GEMINI_FALLBACK_MODEL: 'gemini-flash-lite-latest' });
    const res = await handle(request('/v1/extract', { body: textBody }), env, deps);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('gemini_500');
    const urls = (fetch.mock.calls as unknown as [string][]).map(([url]) => url);
    expect(urls.map((u) => u.split('/models/')[1])).toEqual([
      'gemini-flash-latest:generateContent',
      'gemini-flash-latest:generateContent',
      'gemini-flash-lite-latest:generateContent',
    ]);
    expect(sleeps).toEqual([1_000, 2_000]);
    expect(logs[1]).toContain('"nextModel":"fallback"');
  });

  describe('30秒で答えが無ければ、待ちながら軽いモデルにも頼む（Q-A53）', () => {
    const MAIN = 'gemini-flash-latest';
    const LITE = 'gemini-flash-lite-latest';
    type Reply = { afterMs: number; response: () => Response };
    const ok = (title: string) => () => geminiResponse({ title, entries: [], notes: null });
    beforeEach(() => {
      vi.useFakeTimers({ now: NOW });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** モデルごとに、決めた時間のあとで答える Gemini */
    function start(replies: Record<string, Reply>, env = testEnv({ GEMINI_FALLBACK_MODEL: LITE })) {
      const { deps, logs } = setup();
      const calls: string[] = [];
      const aborted: string[] = [];
      const fetch = (url: string, init: RequestInit) => {
        const model = url.split('/models/')[1]?.split(':')[0] ?? '';
        calls.push(model);
        return new Promise<Response>((resolve, reject) => {
          const reply = replies[model];
          if (reply) setTimeout(() => resolve(reply.response()), reply.afterMs);
          init.signal?.addEventListener('abort', () => {
            aborted.push(model);
            reject(new Error('aborted'));
          });
        });
      };
      return { pending: handle(request('/v1/extract', { body: textBody }), env, { ...deps, fetch }), calls, aborted, logs };
    }
    const titleOf = async (res: Response) => ((await res.json()) as { title: string }).title;

    it('30秒までは通常のモデルだけ。30秒で軽いモデルにも頼み、先に読めた軽いモデルの結果を使って通常のモデルを中止する', async () => {
      const t = start({ [LITE]: { afterMs: 15_000, response: ok('軽い') } });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(t.calls).toEqual([MAIN]);
      await vi.advanceTimersByTimeAsync(1);
      expect(t.calls).toEqual([MAIN, LITE]);
      expect(t.aborted).toEqual([]);
      await vi.advanceTimersByTimeAsync(15_000);
      const res = await t.pending;
      expect(res.status).toBe(200);
      expect(await titleOf(res)).toBe('軽い');
      expect(t.aborted).toEqual([MAIN]);
      expect(t.logs).toEqual([
        JSON.stringify({ endpoint: 'extract', backup: 'start' }),
        JSON.stringify({ endpoint: 'extract', backup: 'ok' }),
        JSON.stringify({ endpoint: 'extract', method: 'POST', status: 200 }),
      ]);
    });

    it('30秒以内に答えれば、軽いモデルには頼まない', async () => {
      const t = start({ [MAIN]: { afterMs: 29_000, response: ok('通常') } });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await titleOf(await t.pending)).toBe('通常');
      expect(t.calls).toEqual([MAIN]);
    });

    it('通常のモデルが先に答えれば（または軽いモデルが失敗しても）、通常のモデルの結果を使う', async () => {
      const slowLite = start({ [MAIN]: { afterMs: 40_000, response: ok('通常') } });
      await vi.advanceTimersByTimeAsync(40_000);
      expect(await titleOf(await slowLite.pending)).toBe('通常');
      expect(slowLite.aborted).toEqual([LITE]);
      expect(slowLite.logs.join()).not.toContain('failed');

      const failedLite = start({
        [MAIN]: { afterMs: 82_000, response: ok('通常') },
        [LITE]: { afterMs: 1_000, response: () => new Response('{}', { status: 503 }) },
      });
      await vi.advanceTimersByTimeAsync(82_000);
      expect(await titleOf(await failedLite.pending)).toBe('通常');
      expect(failedLite.logs[1]).toBe(
        JSON.stringify({ endpoint: 'extract', backup: 'failed', upstreamStatus: 503, reason: 'http', finishReason: null }),
      );
    });

    it('軽いモデルの応答の形が違うときも、通常のモデルを待つ', async () => {
      const t = start({
        [MAIN]: { afterMs: 60_000, response: ok('通常') },
        [LITE]: { afterMs: 1_000, response: () => geminiResponse({ title: 'x' }) },
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await titleOf(await t.pending)).toBe('通常');
    });

    it('両方とも答えなければ、85秒で 502（gemini_timeout）', async () => {
      const t = start({});
      await vi.advanceTimersByTimeAsync(85_000);
      const res = await t.pending;
      expect(res.status).toBe(502);
      expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('gemini_timeout');
      expect(t.calls).toEqual([MAIN, LITE]);
    });

    it('軽いモデルの設定が無ければ、通常のモデルだけで 85秒まで待つ', async () => {
      const t = start({ [MAIN]: { afterMs: 80_000, response: ok('通常') } }, testEnv());
      await vi.advanceTimersByTimeAsync(80_000);
      expect(await titleOf(await t.pending)).toBe('通常');
      expect(t.calls).toEqual([MAIN]);
    });
  });

  it('無料枠の上限（429）・キーの誤り（400）はやり直さない', async () => {
    for (const status of [429, 400]) {
      const { env, deps, fetch } = setup([new Response('{}', { status })]);
      const res = await handle(request('/v1/extract', { body: textBody }), env, deps);
      expect(res.status).toBe(502);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('Gemini の応答の形が違えば 502', async () => {
    const { env, deps, logs } = setup([geminiResponse({ title: 'x' })]);
    const res = await handle(request('/v1/extract', { body: textBody }), env, deps);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('gemini_bad_shape');
    expect(logs[0]).toBe(JSON.stringify({ endpoint: 'extract', upstreamStatus: 200, reason: 'bad_shape', finishReason: null }));
  });
});

describe('POST /v1/items（Q-A43）', () => {
  const itemsBody = { heading: '遠足', content: 'お弁当・水筒を持たせてください。着替えを2組' };
  const ok = () =>
    geminiResponse({
      items: [
        { name: ' お弁当 ', quantity: 1 },
        { name: '水筒', quantity: 1 },
        { name: '着替え', quantity: 2 },
        { name: 'お弁当を持たせてください。'.repeat(3), quantity: 1 },
      ],
    });

  it('見出しと内容だけを送り、検証した候補を返す。回数は持ち物の候補で数える', async () => {
    const { env, deps, fetch, counters } = setup([ok()]);
    const res = await handle(request('/v1/items', { body: { ...itemsBody, extra: 'x' } }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        { name: 'お弁当', quantity: 1 },
        { name: '水筒', quantity: 1 },
        { name: '着替え', quantity: 2 },
      ],
    });
    expect(counters.values.get(counterKey('items', NOW))).toBe('1');
    expect(counters.values.get(counterKey('advice', NOW))).toBeUndefined();
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual(itemsBody);
    expect(body.generationConfig.temperature).toBe(0);
    expect(body.generationConfig.maxOutputTokens).toBe(2_048);
    expect(body.generationConfig.responseSchema.required).toEqual(['items']);
    expect(body.systemInstruction.parts[0].text).toContain('持ち物');
  });

  it('持ち物が無ければ空の候補', async () => {
    const { env, deps } = setup([geminiResponse({ items: [] })]);
    const res = await handle(request('/v1/items', { body: { heading: '給食', content: 'カレーライス' } }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [] });
  });

  it('本文の形が違えば 400（回数を使わず Gemini も呼ばない）', async () => {
    const { env, deps, fetch, counters } = setup();
    const res = await handle(request('/v1/items', { body: { heading: '遠足', content: '' } }), env, deps);
    expect(res.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(counters.values.size).toBe(0);
  });

  it('本文が 8KB を超えたら 413', async () => {
    const { env, deps } = setup();
    const res = await handle(request('/v1/items', { body: { ...itemsBody, pad: 'a'.repeat(9 * 1024) } }), env, deps);
    expect(res.status).toBe(413);
  });

  it('1日の上限は持ち物の候補ごと。上限に達したら 429、未設定なら使わせない', async () => {
    const { env, deps, counters, fetch } = setup();
    counters.values.set(counterKey('items', NOW), '2');
    const res = await handle(request('/v1/items', { body: itemsBody }), env, deps);
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe('daily_limit');
    const unset = await handle(request('/v1/items', { body: itemsBody }), testEnv({ DAILY_LIMIT_ITEMS: undefined }), deps);
    expect(unset.status).toBe(429);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('Gemini の応答の形が違えば 502', async () => {
    const { env, deps } = setup([geminiResponse({ names: ['お弁当'] })]);
    const res = await handle(request('/v1/items', { body: itemsBody }), env, deps);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { detail: string } }).error.detail).toBe('gemini_bad_shape');
  });

  it('軽いモデルで頼み、6秒で答えが無ければ打ち切って、すぐもう一度頼む', async () => {
    vi.useFakeTimers({ now: NOW });
    try {
      const { deps, sleeps } = setup();
      const env = testEnv({ GEMINI_FALLBACK_MODEL: 'gemini-flash-lite-latest' });
      const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (fetch.mock.calls.length === 1) {
          return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
        }
        return ok();
      });
      const pending = handle(request('/v1/items', { body: itemsBody }), env, { ...deps, fetch });
      await vi.advanceTimersByTimeAsync(5_999);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const res = await pending;
      expect(res.status).toBe(200);
      const models = (fetch.mock.calls as unknown as [string][]).map(([url]) => url.split('/models/')[1]?.split(':')[0]);
      expect(models).toEqual(['gemini-flash-lite-latest', 'gemini-flash-lite-latest']);
      expect(sleeps).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('成功したときのログに中身を出さない', async () => {
    const { env, deps, logs } = setup([ok()]);
    await handle(request('/v1/items', { body: itemsBody }), env, deps);
    expect(logs).toEqual([JSON.stringify({ endpoint: 'items', method: 'POST', status: 200 })]);
  });
});

