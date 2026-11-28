/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 共有モード（第2段階）の Supabase の URL。VITE_SUPABASE_ANON_KEY と両方設定すると共有モード（design.md 9.10） */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase の anon key（公開してよい鍵） */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** 開発専用: '1' なら `npm run dev` で偽物の共有モード（src/dev/fakeSharedRuntime.ts）。本番ビルドでは無視される */
  readonly VITE_FAKE_SHARED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
