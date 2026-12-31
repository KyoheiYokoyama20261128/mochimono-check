import {
  ADVICE_LIMITS,
  EXTRACT_LIMITS,
  ITEMS_LIMITS,
  parseAdviceResponse,
  parseExtractResponse,
  parseItemsResponse,
  validateAdviceRequest,
  validateExtractRequest,
  validateItemsRequest,
  type RelayErrorCode,
} from '../../contract/relay';
import { readJsonBody } from './body';
import { consumeDaily } from './dailyLimit';
import type { Env } from './env';
import { callGemini, isRetryable, UpstreamError, type FetchLike, type GeminiPart, type GeminiRequest } from './gemini';
import { allowedOrigin, corsHeaders, preflightHeaders } from './origin';
import { pushConfig, pushReady, pushTest } from './push';
import {
  adviceResponseSchema,
  adviceSystemInstruction,
  EXTRACT_RESPONSE_SCHEMA,
  extractSystemInstruction,
  ITEMS_RESPONSE_SCHEMA,
  ITEMS_SYSTEM_INSTRUCTION,
} from './prompts';
import { RelayError } from './relayError';
import { runScheduled } from './scheduled';

/** Gemini を呼ぶ端点 */
type GeminiEndpoint = 'advice' | 'extract' | 'items';
/** 中継サーバーの端点（ログの endpoint にも使う） */
type Route = GeminiEndpoint | 'push_config' | 'push_ready' | 'push_test';

/** 中継サーバーの時間切れ（フロントの時間切れ 25秒・90秒・15秒より少し短く） */
export const GEMINI_TIMEOUT_MS = { advice: 20_000, extract: 85_000, items: 12_000 } as const;
/** 出力の上限（考えた分も含まれるので、欲しい出力より大きめに） */
export const GEMINI_MAX_OUTPUT_TOKENS = { advice: 8_192, extract: 65_536, items: 2_048 } as const;
/** やり直しの前に待つ時間（読み取りの2回目・3回目）。3回目は GEMINI_FALLBACK_MODEL があればそれを使う */
export const GEMINI_RETRY_DELAYS_MS = [1_000, 2_000] as const;
/**
 * アドバイスの1回目に待つ時間。これを過ぎたら打ち切り、残りの時間でもう一度頼む。
 * アドバイスは最初から GEMINI_FALLBACK_MODEL（軽いモデル）を使う（通常のモデルが 20秒以内に答えないことがあったため。2026-12-03）
 */
export const ADVICE_FIRST_ATTEMPT_MS = 10_000;
/** 持ち物の候補の1回目に待つ時間（Q-A43）。過ぎたら打ち切り、残りの時間（約6秒）でもう一度頼む */
export const ITEMS_FIRST_ATTEMPT_MS = 6_000;
/**
 * 読み取りで、GEMINI_MODEL がこの時間を過ぎても答えないとき、GEMINI_FALLBACK_MODEL（軽いモデル）にも同時に頼む（Q-A53）。
 * 献立表のように項目の多い資料では GEMINI_MODEL が 80秒以上かかり、85秒に間に合わないことがあるため。
 * GEMINI_MODEL は打ち切らずに待ち続け、先に読み取れた方を使う
 */
export const EXTRACT_BACKUP_AFTER_MS = 30_000;
/** 残り時間がこれより短ければ、やり直さない */
const MIN_ATTEMPT_MS = 5_000;

interface Attempt {
  model: 'main' | 'fallback';
  /** この回の前に待つ時間 */
  delayMs: number;
  /** この回だけの待ち時間の上限（これで時間切れになったら次の回へ進む） */
  maxMs?: number;
}

/**
 * 呼び方の計画（'fallback' は GEMINI_FALLBACK_MODEL＝軽いモデル。未設定なら GEMINI_MODEL）。
 * - アドバイス: 最初から軽いモデル。10秒まで待ち、時間切れ・混雑なら、すぐ軽いモデルでもう一度（残りの約10秒）
 * - 読み取り: 混雑なら 1秒・2秒待ってやり直す。3回目は軽いモデル（時間切れはやり直さない。85秒まるごと待つ）。
 *   30秒で答えが無ければ、待ちながら軽いモデルにも頼む（withBackup）
 * - 持ち物の候補: アドバイスと同じく最初から軽いモデル。6秒まで待ち、時間切れ・混雑なら、すぐもう一度（残りの約6秒）
 */
const ATTEMPTS: Record<GeminiEndpoint, readonly Attempt[]> = {
  advice: [
    { model: 'fallback', delayMs: 0, maxMs: ADVICE_FIRST_ATTEMPT_MS },
    { model: 'fallback', delayMs: 0 },
  ],
  extract: [
    { model: 'main', delayMs: 0 },
    { model: 'main', delayMs: GEMINI_RETRY_DELAYS_MS[0] },
    { model: 'fallback', delayMs: GEMINI_RETRY_DELAYS_MS[1] },
  ],
  items: [
    { model: 'fallback', delayMs: 0, maxMs: ITEMS_FIRST_ATTEMPT_MS },
    { model: 'fallback', delayMs: 0 },
  ],
};

const STATUS: Record<RelayErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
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
  unauthorized: 'ログインを確かめられませんでした',
  forbidden_origin: '許可されていないオリジンです',
  not_found: '見つかりません',
  method_not_allowed: 'POST だけ使えます',
  too_large: '本文が大きすぎます',
  daily_limit: '今日の上限に達しました',
  upstream_error: 'AI の応答を得られませんでした',
  internal: 'エラーが起きました',
};

export interface Deps {
  fetch: FetchLike;
  now: () => Date;
  log: (line: string) => void;
  /** 待つ（テストでは待たない偽物） */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Gemini を ATTEMPTS の計画どおりに呼ぶ。混雑（503）・一時的な 500・通信エラー、
 * またはその回だけの上限（maxMs）での時間切れなら次の回へ進む。
 * 全体で totalMs を超えない。やり直したことはログに残す（状態番号だけ）
 */
async function callGeminiWithRetry(
  endpoint: GeminiEndpoint,
  req: Omit<GeminiRequest, 'apiKey' | 'model' | 'timeoutMs'>,
  totalMs: number,
  env: Env,
  deps: Deps,
): Promise<unknown> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fallback = env.GEMINI_FALLBACK_MODEL?.trim() || env.GEMINI_MODEL;
  const modelOf = (a: Attempt) => (a.model === 'main' ? env.GEMINI_MODEL : fallback);
  const plan = ATTEMPTS[endpoint];
  const deadline = Date.now() + totalMs;
  for (let i = 0; ; i++) {
    const step = plan[i];
    if (step === undefined) throw new Error('unreachable');
    if (step.delayMs > 0) await sleep(step.delayMs);
    const remaining = Math.max(1, deadline - Date.now());
    // この回だけの上限が、全体の残りより短いときだけ「この回の打ち切り」になる
    const capped = step.maxMs !== undefined && step.maxMs < remaining;
    try {
      return await callGemini(
        { ...req, apiKey: env.GEMINI_API_KEY, model: modelOf(step), timeoutMs: capped ? (step.maxMs as number) : remaining },
        deps.fetch,
      );
    } catch (e) {
      const next = plan[i + 1];
      const retryable = e instanceof UpstreamError && (isRetryable(e) || (capped && e.reason === 'timeout'));
      if (!retryable || next === undefined || deadline - Date.now() - next.delayMs < MIN_ATTEMPT_MS) throw e;
      const nextModel = modelOf(next) === modelOf(step) ? 'same' : 'fallback';
      deps.log(JSON.stringify({ endpoint, retry: i + 1, ...e.toLog(), nextModel }));
    }
  }
}

/**
 * main を始め、afterMs を過ぎても終わらなければ backup も始めて、先に成功した方を返す（もう片方は中止する）。
 * main が afterMs より前に失敗したら、backup は始めずにその失敗を投げる。両方失敗したら main の失敗を投げる
 */
async function withBackup<T>(
  main: (signal: AbortSignal) => Promise<T>,
  backup: (signal: AbortSignal) => Promise<T>,
  afterMs: number,
): Promise<T> {
  const controller = new AbortController();
  const first = main(controller.signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), afterMs);
  });
  try {
    const winner = await Promise.race([first.then((value) => ({ value })), late]);
    if (winner !== 'late') return winner.value;
    const second = backup(controller.signal);
    // 両方失敗したときは main の失敗を投げる（second の失敗は握りつぶす）
    return await Promise.any([first, second]).catch(() => first);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

const ROUTES: Record<string, Route> = {
  '/v1/advice': 'advice',
  '/v1/extract': 'extract',
  '/v1/items': 'items',
  '/v1/push/config': 'push_config',
  '/v1/push/ready': 'push_ready',
  '/v1/push/test': 'push_test',
};

const HANDLERS: Record<Route, (request: Request, env: Env, deps: Deps) => Promise<unknown>> = {
  advice: (request, env, deps) => advice(request, env, deps),
  extract: (request, env, deps) => extract(request, env, deps),
  items: (request, env, deps) => items(request, env, deps),
  push_config: (_request, env, deps) => pushConfig(env, deps),
  push_ready: (request, env, deps) => pushReady(request, env, deps),
  push_test: (request, env, deps) => pushTest(request, env, deps),
};

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}

function errorResponse(code: RelayErrorCode, headers: Record<string, string>, detail?: string): Response {
  return json(STATUS[code], { error: { code, message: MESSAGES[code], ...(detail !== undefined ? { detail } : {}) } }, headers);
}

/** リクエスト1件の処理。ログは回数・ステータスだけ（中身は出さない） */
export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname;
  const endpoint: Route | undefined = ROUTES[path];
  const origin = allowedOrigin(request, env);
  const response = await route(request, env, deps, endpoint, origin);
  deps.log(JSON.stringify({ endpoint: endpoint ?? 'unknown', method: request.method, status: response.status }));
  return response;
}

async function route(request: Request, env: Env, deps: Deps, endpoint: Route | undefined, origin: string | null): Promise<Response> {
  // 許可されていないオリジン（Origin なしも）は CORS ヘッダーを付けずに 403
  if (origin === null) return errorResponse('forbidden_origin', {});
  if (request.method === 'OPTIONS') {
    return endpoint === undefined ? errorResponse('not_found', corsHeaders(origin)) : new Response(null, { status: 204, headers: preflightHeaders(origin) });
  }
  const cors = corsHeaders(origin);
  if (endpoint === undefined) return errorResponse('not_found', cors);
  if (request.method !== 'POST') return errorResponse('method_not_allowed', { ...cors, Allow: 'POST, OPTIONS' });
  try {
    const result = await HANDLERS[endpoint](request, env, deps);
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

function consume(env: Env, endpoint: GeminiEndpoint, deps: Deps): Promise<void> {
  return consumeDaily(env, endpoint, deps.now());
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
  const geminiReq = {
    systemInstruction: extractSystemInstruction(req),
    parts,
    responseSchema: EXTRACT_RESPONSE_SCHEMA,
    temperature: 0,
    maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS.extract,
  };
  const parse = (raw: unknown) => {
    const result = parseExtractResponse(raw);
    if (result === null) throw new UpstreamError(200, 'bad_shape');
    return result;
  };
  const main = async (signal?: AbortSignal) =>
    parse(await callGeminiWithRetry('extract', { ...geminiReq, signal }, GEMINI_TIMEOUT_MS.extract, env, deps));
  const backupModel = env.GEMINI_FALLBACK_MODEL?.trim() || env.GEMINI_MODEL;
  const backup = async (signal: AbortSignal) => {
    deps.log(JSON.stringify({ endpoint: 'extract', backup: 'start' }));
    const timeoutMs = GEMINI_TIMEOUT_MS.extract - EXTRACT_BACKUP_AFTER_MS;
    try {
      const result = parse(await callGemini({ ...geminiReq, signal, apiKey: env.GEMINI_API_KEY, model: backupModel, timeoutMs }, deps.fetch));
      deps.log(JSON.stringify({ endpoint: 'extract', backup: 'ok' }));
      return result;
    } catch (e) {
      // GEMINI_MODEL が先に答えて中止したときは、失敗として残さない
      if (!signal.aborted && e instanceof UpstreamError) deps.log(JSON.stringify({ endpoint: 'extract', backup: 'failed', ...e.toLog() }));
      throw e;
    }
  };
  const parsed = backupModel === env.GEMINI_MODEL ? await main() : await withBackup(main, backup, EXTRACT_BACKUP_AFTER_MS);
  return { ...parsed, title: parsed.title.trim().length > 0 ? parsed.title.trim() : req.title };
}

/** 情報1件から持ち物の候補を出す（3.4a。Q-A43）。送るのは見出しと内容だけ */
async function items(request: Request, env: Env, deps: Deps) {
  const req = validateItemsRequest(await readBody(request, ITEMS_LIMITS.bodyMaxBytes));
  if (req === null) throw new RelayError('bad_request');
  assertConfigured(env);
  await consume(env, 'items', deps);
  const raw = await callGeminiWithRetry(
    'items',
    {
      systemInstruction: ITEMS_SYSTEM_INSTRUCTION,
      parts: [{ text: JSON.stringify(req) }],
      responseSchema: ITEMS_RESPONSE_SCHEMA,
      temperature: 0,
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS.items,
    },
    GEMINI_TIMEOUT_MS.items,
    env,
    deps,
  );
  const parsed = parseItemsResponse(raw);
  if (parsed === null) throw new UpstreamError(200, 'bad_shape');
  return parsed;
}

/** Workers の定期実行の引数のうち使う部分（@cloudflare/workers-types は入れない） */
interface ScheduledEventLike {
  /** 実行の予定時刻（UTC のミリ秒） */
  scheduledTime: number;
}
interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

/** 定期実行（通知の「準備がまだ」・予告。design.md 5.17）。ログは件数・状態番号だけ */
export async function scheduled(event: ScheduledEventLike, env: Env, deps: Deps): Promise<void> {
  try {
    const summary = await runScheduled(new Date(event.scheduledTime), env, deps);
    deps.log(JSON.stringify({ cron: 'push', ...summary }));
  } catch (e) {
    deps.log(JSON.stringify({ cron: 'push', internal: e instanceof Error ? e.name : 'unknown' }));
  }
}

const productionDeps = (): Deps => ({
  fetch: (input, init) => fetch(input, init),
  now: () => new Date(),
  log: (line) => console.log(line),
});

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, productionDeps());
  },
  scheduled(event: ScheduledEventLike, env: Env, ctx: ExecutionContextLike): void {
    ctx.waitUntil(scheduled(event, env, productionDeps()));
  },
};
