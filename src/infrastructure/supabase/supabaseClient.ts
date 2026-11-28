import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfig } from './config';

/** ログインのセッションを保存する localStorage のキー */
export const AUTH_STORAGE_KEY = 'mochimono-check:auth';

/** 共有モードの Supabase クライアント（design.md 9.9）。anon key は公開してよい鍵で、守りは RLS */
export function createSupabaseClient(config: SupabaseConfig): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // HashRouter の #/... をトークンとして解析させない。OTP なので URL は使わない
      detectSessionInUrl: false,
      storageKey: AUTH_STORAGE_KEY,
    },
  });
}
