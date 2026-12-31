/** Gemini が使えなかった理由の種類（ログ用。中身は含まない） */
export type UpstreamReason = 'http' | 'timeout' | 'network' | 'not_json' | 'no_text' | 'text_not_json' | 'bad_shape';

/** Gemini が使えなかった（エラー・時間切れ・JSON でない）。中身（Gemini のエラー本文）は持たない */
export class UpstreamError extends Error {
  constructor(
    readonly status: number | null,
    readonly reason: UpstreamReason = 'http',
    /** 候補の finishReason（MAX_TOKENS・SAFETY など。英大文字と _ だけ） */
    readonly finishReason: string | null = null,
  ) {
    super('upstream_error');
  }

  /** 応答に付ける原因の印（gemini_404・gemini_timeout・gemini_max_tokens など） */
  toDetail(): string {
    if (this.reason === 'http' && this.status !== null) return `gemini_${this.status}`;
    if (this.finishReason !== null) return `gemini_${this.finishReason.toLowerCase()}`.slice(0, 40);
    return `gemini_${this.reason}`;
  }

  /** ログに出す形（状態番号・理由の種類だけ） */
  toLog(): { upstreamStatus: number | null; reason: UpstreamReason; finishReason: string | null } {
    return { upstreamStatus: this.status, reason: this.reason, finishReason: this.finishReason };
  }
}

export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface GeminiRequest {
  apiKey: string;
  model: string;
  systemInstruction: string;
  parts: GeminiPart[];
  responseSchema: unknown;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  /** 呼び出し元が中止する合図（もう1つのモデルが先に答えたときなど） */
  signal?: AbortSignal;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function generateContentUrl(model: string): string {
  return `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
}

/** 送る本文。API キーは本文・URL に入れず、ヘッダー x-goog-api-key で送る */
export function buildGeminiBody(req: Omit<GeminiRequest, 'apiKey' | 'timeoutMs' | 'signal'>): unknown {
  return {
    systemInstruction: { parts: [{ text: req.systemInstruction }] },
    contents: [{ role: 'user', parts: req.parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: req.responseSchema,
      temperature: req.temperature,
      maxOutputTokens: req.maxOutputTokens,
      ...thinkingConfigFor(req.model),
    },
  };
}

/**
 * 考える量の指定（読み取り・短い文には深い思考はいらないので少なめにして、速さと出力の上限を守る）。
 * - gemini-2.x の flash: thinkingBudget 0（考えない）
 * - gemini-2.x のそれ以外（pro など）: 指定しない（0 にできないため）
 * - それ以外（gemini-3 以降・gemini-flash-latest などの別名）: thinkingLevel 'low'
 */
export function thinkingConfigFor(model: string): { thinkingConfig?: Record<string, unknown> } {
  if (/^gemini-2\./.test(model)) return model.includes('flash') ? { thinkingConfig: { thinkingBudget: 0 } } : {};
  return { thinkingConfig: { thinkingLevel: 'low' } };
}

/** やり直せば通るかもしれない失敗（Gemini の混雑 503・一時的な 500・通信エラー）。429（無料枠の上限）はやり直さない */
export function isRetryable(e: UpstreamError): boolean {
  return (e.reason === 'http' && (e.status === 500 || e.status === 503)) || e.reason === 'network';
}

/** Gemini を呼び、応答の JSON を返す。失敗はすべて UpstreamError */
export async function callGemini(req: GeminiRequest, fetchImpl: FetchLike): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs);
  const onAbort = () => controller.abort();
  if (req.signal?.aborted) onAbort();
  req.signal?.addEventListener('abort', onAbort, { once: true });
  let res: Response;
  try {
    res = await fetchImpl(generateContentUrl(req.model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': req.apiKey },
      body: JSON.stringify(buildGeminiBody(req)),
      signal: controller.signal,
    });
  } catch {
    throw new UpstreamError(null, controller.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
  }
  if (!res.ok) {
    // エラー本文は読まずに捨てる（応答・ログに出さない）
    await res.body?.cancel();
    throw new UpstreamError(res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new UpstreamError(res.status, 'not_json');
  }
  const text = responseText(data);
  if (text === null) throw new UpstreamError(res.status, 'no_text', finishReasonOf(data));
  try {
    return JSON.parse(text);
  } catch {
    throw new UpstreamError(res.status, 'text_not_json', finishReasonOf(data));
  }
}

/** 候補の finishReason（ログ用。英大文字と _ の 40文字までだけを返す） */
function finishReasonOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    const block = (data as { promptFeedback?: { blockReason?: unknown } }).promptFeedback?.blockReason;
    return typeof block === 'string' && /^[A-Z_]{1,40}$/.test(block) ? `BLOCKED_${block}`.slice(0, 48) : 'NO_CANDIDATES';
  }
  const r = (candidates[0] as { finishReason?: unknown }).finishReason;
  return typeof r === 'string' && /^[A-Z_]{1,40}$/.test(r) ? r : null;
}

/** candidates[0].content.parts[].text をつなぐ。途中で切れた（MAX_TOKENS 等）ものは null */
function responseText(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const c = candidates[0] as { finishReason?: unknown; content?: { parts?: unknown } };
  if (c.finishReason !== undefined && c.finishReason !== 'STOP') return null;
  const parts = c.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .map((p) => (typeof p === 'object' && p !== null && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : ''))
    .join('');
  return text.length > 0 ? text : null;
}
