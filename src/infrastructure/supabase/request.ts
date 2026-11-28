import { RemoteCallError, toRemoteCallError } from './errors';

/** supabase-js の結果（PostgREST・RPC） */
export interface SupabaseResult<T> {
  data: T | null;
  error: unknown;
  status?: number;
}

/**
 * supabase-js の呼び出しを実行し、結果の error を RemoteCallError にして投げる。
 * 投げられた例外（fetch の TypeError など）も同じ形にする。
 */
export async function request<T>(run: () => PromiseLike<SupabaseResult<T>>): Promise<T | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    // 圏外なら待たずに失敗させる（GET は supabase-js が数回再試行するため）
    throw new RemoteCallError('network', null, 'navigator.onLine is false', 0);
  }
  let result: SupabaseResult<T>;
  try {
    result = await run();
  } catch (e) {
    throw toRemoteCallError(e);
  }
  if (result.error !== null && result.error !== undefined) throw toRemoteCallError(result.error, result.status);
  return result.data;
}
