/// <reference types="vite/client" />

/** アプリの版（ビルドしたコミットの短い ID。vite.config.ts の define。エラーの画面の「詳しい内容」に出す） */
declare const __APP_BUILD_ID__: string;

interface ImportMetaEnv {
  /** 共有モード（第2段階）の Supabase の URL。VITE_SUPABASE_ANON_KEY と両方設定すると共有モード（design.md 9.10） */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase の anon key（公開してよい鍵） */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** 開発専用: '1' なら `npm run dev` で偽物の共有モード（src/dev/fakeSharedRuntime.ts）。本番ビルドでは無視される */
  readonly VITE_FAKE_SHARED?: string;
  /** 中継サーバー（Cloudflare Workers）の URL。無ければルールのアドバイスと手入力の登録だけ（docs/worker-setup.md） */
  readonly VITE_ADVICE_RELAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
