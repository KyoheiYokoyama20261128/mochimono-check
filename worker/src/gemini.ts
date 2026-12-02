/** Gemini が使えなかった（エラー・時間切れ・JSON でない）。中身（Gemini のエラー本文）は持たない */
export class UpstreamError extends Error {
  constructor(readonly status: number | null) {
    super('upstream_error');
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
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function generateContentUrl(model: string): string {
  return `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
}

/** 送る本文。API キーは本文・URL に入れず、ヘッダー x-goog-api-key で送る */
export function buildGeminiBody(req: Omit<GeminiRequest, 'apiKey' | 'timeoutMs'>): unknown {
  return {
    systemInstruction: { parts: [{ text: req.systemInstruction }] },
    contents: [{ role: 'user', parts: req.parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: req.responseSchema,
      temperature: req.temperature,
      maxOutputTokens: req.maxOutputTokens,
      // flash は考える時間を使わない（出力トークンを使い切らないように）
      ...(req.model.includes('flash') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
}

/** Gemini を呼び、応答の JSON を返す。失敗はすべて UpstreamError */
export async function callGemini(req: GeminiRequest, fetchImpl: FetchLike): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(generateContentUrl(req.model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': req.apiKey },
      body: JSON.stringify(buildGeminiBody(req)),
      signal: controller.signal,
    });
  } catch {
    throw new UpstreamError(null);
  } finally {
    clearTimeout(timer);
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
    throw new UpstreamError(res.status);
  }
  const text = responseText(data);
  if (text === null) throw new UpstreamError(res.status);
  try {
    return JSON.parse(text);
  } catch {
    throw new UpstreamError(res.status);
  }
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
