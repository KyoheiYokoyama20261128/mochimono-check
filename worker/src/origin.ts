import type { Env } from './env';

/** Origin が ALLOWED_ORIGINS（カンマ区切り）に完全一致すればそのオリジン、でなければ null（Origin なしも null） */
export function allowedOrigin(request: Request, env: Pick<Env, 'ALLOWED_ORIGINS'>): string | null {
  const origin = request.headers.get('Origin');
  if (origin === null || origin === '') return null;
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  return allowed.includes(origin) ? origin : null;
}

/** 許可オリジンへの応答に付ける CORS ヘッダー */
export function corsHeaders(origin: string): Record<string, string> {
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

/** プリフライト（OPTIONS）への応答ヘッダー */
export function preflightHeaders(origin: string): Record<string, string> {
  return {
    ...corsHeaders(origin),
    'Access-Control-Allow-Methods': 'POST',
    // Authorization は通知の端点（ログインのトークン）
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}
