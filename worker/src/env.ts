/** Workers KV のうち使う部分（テストでは Map の偽物に差し替える） */
export interface CounterStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** wrangler.toml の vars・シークレット・KV（design-advice.md 3.1） */
export interface Env {
  ALLOWED_ORIGINS: string;
  GEMINI_MODEL: string;
  /** GEMINI_MODEL が混雑（503）などで使えないときに最後に試すモデル（任意） */
  GEMINI_FALLBACK_MODEL?: string;
  DAILY_LIMIT_ADVICE: string;
  DAILY_LIMIT_EXTRACT: string;
  /** 持ち物の候補（/v1/items。Q-A43）の1日の上限。未設定なら 0 回（いつも 429。アプリは今までどおりの下書き） */
  DAILY_LIMIT_ITEMS?: string;
  /** `wrangler secret put GEMINI_API_KEY` で登録する。ログ・応答には絶対に出さない */
  GEMINI_API_KEY: string;
  /** 通知（/v1/push/ready・test。design.md 5.17）の1日の上限（合計）。未設定なら 0 回（いつも 429） */
  DAILY_LIMIT_PUSH?: string;
  /** 通知の送る元の鍵（VAPID。P-256 の JWK の JSON）。シークレット。ログ・応答には絶対に出さない */
  VAPID_PRIVATE_KEY?: string;
  /** 通知の送る元の連絡先（https の URL か mailto:）。プッシュサービスに渡す */
  VAPID_SUBJECT?: string;
  /** Supabase の URL（https://<project>.supabase.co）。シークレット */
  SUPABASE_URL?: string;
  /** Supabase のサービスの鍵（service_role / secret key。RLS の外で読む）。シークレット。ログ・応答には絶対に出さない */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  COUNTERS: CounterStore;
}
