import {
  ADVICE_LIMITS,
  EXTRACT_LIMITS,
  parseAdviceResponse,
  parseExtractResponse,
  validateAdviceRequest,
  validateExtractRequest,
  type RelayErrorCode,
} from '../../contract/relay';
import { readJsonBody } from './body';
import { parseLimit, tryConsume, type Endpoint } from './dailyLimit';
import type { Env } from './env';
import { callGemini, isRetryable, UpstreamError, type FetchLike, type GeminiPart, type GeminiRequest } from './gemini';
import { allowedOrigin, corsHeaders, preflightHeaders } from './origin';
import { adviceResponseSchema, adviceSystemInstruction, EXTRACT_RESPONSE_SCHEMA, extractSystemInstruction } from './prompts';

/** 中継サーバーの時間切れ（フロントの時間切れ 25秒・90秒より少し短く） */
export const GEMINI_TIMEOUT_MS = { advice: 20_000, extract: 85_000 } as const;
/** 出力の上限（考えた分も含まれるので、欲しい出力より大きめに） */
export const GEMINI_MAX_OUTPUT_TOKENS = { advice: 8_192, extract: 65_536 } as const;
/** やり直しの前に待つ時間（2回目・3回目）。3回目は GEMINI_FALLBACK_MODEL があればそれを使う */
export const GEMINI_RETRY_DELAYS_MS = [1_000, 2_000] as const;
/** 残り時間がこれより短ければ、やり直さない */
const MIN_ATTEMPT_MS = 5_000;

const STATUS: Record<RelayErrorCode, number> = {
  bad_request: 400,
  forbidden_origin: 403,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  daily_limit: 429,
  upstream_error: 502,
  internal: 500,
};

const MESSAGES: Record<RelayErrorCode, string> = {
  bad_request: 'リクエストの形が正しくありません',
  forbidden_origin: '許可されていないオリジンです',
  not_found: '見つかりません',
  method_not_allowed: 'POST だけ使えます',
  too_large: '本文が大きすぎます',
  daily_limit: '今日の上限に達しました',
  upstream_error: 'AI の応答を得られませんでした',
  internal: 'エラーが起きました',
};

class RelayError extends Error {
  constructor(
    readonly code: RelayErrorCode,
    /** 応答に付ける原因の印（not_configured など） */
    readonly detail?: string,
  ) {
    super(code);
  }
}

export interface Deps {
  fetch: FetchLike;
  now: () => Date;
  log: (line: string) => void;
  /** 待つ（テストでは待たない偽物） */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Gemini を呼ぶ。混雑（503）・一時的な 500・通信エラーなら少し待ってやり直す（最大3回。3回目は GEMINI_FALLBACK_MODEL があればそれ）。
 * 全体で totalMs を超えない。やり直したことはログに残す（状態番号だけ）
 */
async function callGeminiWithRetry(
  endpoint: Endpoint,
  req: Omit<GeminiRequest, 'apiKey' | 'model' | 'timeoutMs'>,
  totalMs: number,
  env: Env,
  deps: Deps,
): Promise<unknown> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fallback = env.GEMINI_FALLBACK_MODEL?.trim() || env.GEMINI_MODEL;
  const plan = [
    { model: env.GEMINI_MODEL, delay: 0 },
    { model: env.GEMINI_MODEL, delay: GEMINI_RETRY_DELAYS_MS[0] },
    { model: fallback, delay: GEMINI_RETRY_DELAYS_MS[1] },
  ];
  const deadline = Date.now() + totalMs;
  for (let i = 0; ; i++) {
    const step = plan[i];
    if (step === undefined) throw new Error('unreachable');
    if (step.delay > 0) await sleep(step.delay);
    try {
      return await callGemini({ ...req, apiKey: env.GEMINI_API_KEY, model: step.model, timeoutMs: Math.max(1, deadline - Date.now()) }, deps.fetch);
    } catch (e) {
      const next = plan[i + 1];
      if (!(e instanceof UpstreamError) || !isRetryable(e) || next === undefined || deadline - Date.now() - next.delay < MIN_ATTEMPT_MS) throw e;
      deps.log(JSON.stringify({ endpoint, retry: i + 1, ...e.toLog(), nextModel: next.model === env.GEMINI_MODEL ? 'same' : 'fallback' }));
    }
  }
}

const ROUTES: Record<string, Endpoint> = { '/v1/advice': 'advice', '/v1/extract': 'extract' };

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}

function errorResponse(code: RelayErrorCode, headers: Record<string, string>, detail?: string): Response {
  return json(STATUS[code], { error: { code, message: MESSAGES[code], ...(detail !== undefined ? { detail } : {}) } }, headers);
}

/** リクエスト1件の処理。ログは回数・ステータスだけ（中身は出さない） */
export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname;
  const endpoint: Endpoint | undefined = ROUTES[path];
  const origin = allowedOrigin(request, env);
  const response = await route(request, env, deps, endpoint, origin);
  deps.log(JSON.stringify({ endpoint: endpoint ?? 'unknown', method: request.method, status: response.status }));
  return response;
}

async function route(request: Request, env: Env, deps: Deps, endpoint: Endpoint | undefined, origin: string | null): Promise<Response> {
  // 許可されていないオリジン（Origin なしも）は CORS ヘッダーを付けずに 403
  if (origin === null) return errorResponse('forbidden_origin', {});
  if (request.method === 'OPTIONS') {
    return endpoint === undefined ? errorResponse('not_found', corsHeaders(origin)) : new Response(null, { status: 204, headers: preflightHeaders(origin) });
  }
  const cors = corsHeaders(origin);
  if (endpoint === undefined) return errorResponse('not_found', cors);
  if (request.method !== 'POST') return errorResponse('method_not_allowed', { ...cors, Allow: 'POST, OPTIONS' });
  try {
    const result = endpoint === 'advice' ? await advice(request, env, deps) : await extract(request, env, deps);
    return json(200, result, cors);
  } catch (e) {
    if (e instanceof RelayError) {
      deps.log(JSON.stringify({ endpoint, relayError: e.code, ...(e.detail !== undefined ? { detail: e.detail } : {}) }));
      return errorResponse(e.code, cors, e.detail);
    }
    if (e instanceof UpstreamError) {
      // 原因を調べられるよう、状態番号と理由の種類だけを残す（中身・エラー本文は出さない）
      deps.log(JSON.stringify({ endpoint, ...e.toLog() }));
      // 原因の印（状態番号・種類だけ）を応答に付け、アプリの画面で原因を見分けられるようにする
      return errorResponse('upstream_error', cors, e.toDetail());
    }
    deps.log(JSON.stringify({ endpoint, internal: e instanceof Error ? e.name : 'unknown' }));
    return errorResponse('internal', cors);
  }
}

async function readBody(request: Request, maxBytes: number): Promise<unknown> {
  const body = await readJsonBody(request, maxBytes);
  if (!body.ok) throw new RelayError(body.reason);
  return body.value;
}

async function consume(env: Env, endpoint: Endpoint, deps: Deps): Promise<void> {
  const limit = parseLimit(endpoint === 'advice' ? env.DAILY_LIMIT_ADVICE : env.DAILY_LIMIT_EXTRACT);
  if (!(await tryConsume(env.COUNTERS, endpoint, limit, deps.now()))) throw new RelayError('daily_limit');
}

function assertConfigured(env: Env): void {
  if (typeof env.GEMINI_API_KEY !== 'string' || env.GEMINI_API_KEY.length === 0 || env.GEMINI_MODEL.length === 0) {
    throw new RelayError('internal', 'not_configured');
  }
}

async function advice(request: Request, env: Env, deps: Deps) {
  const req = validateAdviceRequest(await readBody(request, ADVICE_LIMITS.bodyMaxBytes));
  if (req === null) throw new RelayError('bad_request');
  assertConfigured(env);
  await consume(env, 'advice', deps);
  const raw = await callGeminiWithRetry(
    'advice',
    {
      systemInstruction: adviceSystemInstruction(req),
      parts: [{ text: JSON.stringify(req) }],
      responseSchema: adviceResponseSchema(req.template),
      temperature: 0.3,
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS.advice,
    },
    GEMINI_TIMEOUT_MS.advice,
    env,
    deps,
  );
  const parsed = parseAdviceResponse(raw, req.template, req.entries.length);
  if (parsed === null) throw new UpstreamError(200, 'bad_shape');
  return parsed;
}

async function extract(request: Request, env: Env, deps: Deps) {
  const req = validateExtractRequest(await readBody(request, EXTRACT_LIMITS.bodyMaxBytes));
  if (req === null) throw new RelayError('bad_request');
  assertConfigured(env);
  await consume(env, 'extract', deps);
  // 文字のある PDF は文字とページ画像の両方（文字が先）
  const parts: GeminiPart[] = [
    ...(req.text !== null ? [{ text: req.text }] : []),
    ...(req.images ?? []).map((img) => ({ inline_data: { mime_type: img.mimeType, data: img.data } })),
  ];
  const raw = await callGeminiWithRetry(
    'extract',
    {
      systemInstruction: extractSystemInstruction(req),
      parts,
      responseSchema: EXTRACT_RESPONSE_SCHEMA,
      temperature: 0,
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS.extract,
    },
    GEMINI_TIMEOUT_MS.extract,
    env,
    deps,
  );
  const parsed = parseExtractResponse(raw);
  if (parsed === null) throw new UpstreamError(200, 'bad_shape');
  return { ...parsed, title: parsed.title.trim().length > 0 ? parsed.title.trim() : req.title };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, {
      fetch: (input, init) => fetch(input, init),
      now: () => new Date(),
      log: (line) => console.log(line),
    });
  },
};
