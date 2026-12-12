import type { CounterStore, Env } from './env';
import { RelayError } from './relayError';

/** 1日の上限を数える単位（通知は ready と test の合計） */
export type Endpoint = 'advice' | 'extract' | 'items' | 'push';

/** カウンターの有効期限（2日） */
export const COUNTER_TTL_SECONDS = 2 * 24 * 60 * 60;

/** 日本時間の日付（YYYY-MM-DD） */
export function jstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function counterKey(endpoint: Endpoint, now: Date): string {
  return `count:${jstDate(now)}:${endpoint}`;
}

/**
 * 1日の上限まで回数を1つ使う。使えたら true、上限に達していたら false。
 * KV は結果整合なので同時に呼ばれると少し超えることがある（design-advice.md 3.6）
 */
export async function tryConsume(store: CounterStore, endpoint: Endpoint, limit: number, now: Date): Promise<boolean> {
  const key = counterKey(endpoint, now);
  const current = Number.parseInt((await store.get(key)) ?? '0', 10);
  const count = Number.isFinite(current) && current > 0 ? current : 0;
  if (count >= limit) return false;
  await store.put(key, String(count + 1), { expirationTtl: COUNTER_TTL_SECONDS });
  return true;
}

/** 設定値の上限（数字でなければ 0 = 使わせない） */
export function parseLimit(value: string | undefined): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 設定の上限まで1回使う。上限に達していれば 429 daily_limit */
export async function consumeDaily(env: Env, endpoint: Endpoint, now: Date): Promise<void> {
  const limits: Record<Endpoint, string | undefined> = {
    advice: env.DAILY_LIMIT_ADVICE,
    extract: env.DAILY_LIMIT_EXTRACT,
    items: env.DAILY_LIMIT_ITEMS,
    push: env.DAILY_LIMIT_PUSH,
  };
  if (!(await tryConsume(env.COUNTERS, endpoint, parseLimit(limits[endpoint]), now))) throw new RelayError('daily_limit');
}
