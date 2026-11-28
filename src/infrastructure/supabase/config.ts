/** Supabase の接続先（ビルド時の環境変数 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY。design.md 9.9・9.10） */
export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/** 環境変数が片方だけ設定されている（設定漏れ） */
export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SupabaseConfigError';
  }
}

function nonEmpty(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * 両方が空でない文字列なら設定を返し、両方とも空（未設定）なら null（ローカルモード）。
 * 片方だけなら SupabaseConfigError を投げる（設定漏れのまま気づかずローカルモードで動かないように）。
 */
export function readSupabaseConfig(env: {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}): SupabaseConfig | null {
  const url = nonEmpty(env.VITE_SUPABASE_URL);
  const anonKey = nonEmpty(env.VITE_SUPABASE_ANON_KEY);
  if (url === null && anonKey === null) return null;
  if (url === null || anonKey === null) {
    throw new SupabaseConfigError('VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY は両方設定してください');
  }
  return { url, anonKey };
}
