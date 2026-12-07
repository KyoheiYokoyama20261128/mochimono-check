import type { CounterStore, Env } from './env';

/** Workers KV の偽物 */
export class FakeCounterStore implements CounterStore {
  readonly values = new Map<string, string>();
  readonly ttls = new Map<string, number | undefined>();

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    this.values.set(key, value);
    this.ttls.set(key, options?.expirationTtl);
  }
}

export const ORIGIN = 'https://example.github.io';
export const SECRET = 'test-secret-key-do-not-log';

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    ALLOWED_ORIGINS: `${ORIGIN}, http://localhost:5173`,
    GEMINI_MODEL: 'gemini-flash-latest',
    DAILY_LIMIT_ADVICE: '3',
    DAILY_LIMIT_EXTRACT: '2',
    DAILY_LIMIT_ITEMS: '2',
    GEMINI_API_KEY: SECRET,
    COUNTERS: new FakeCounterStore(),
    ...overrides,
  };
}

/** Gemini の正常な応答（JSON を文字列で返す） */
export function geminiResponse(value: unknown, finishReason = 'STOP'): Response {
  return new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(value) }] } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
