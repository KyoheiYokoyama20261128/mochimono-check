import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createAppRuntime } from './composition';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { readSupabaseConfig } from './infrastructure/supabase/config';
import { requestPersistentStorage } from './infrastructure/persistentStorage';
import { installStaleVersionReload } from './ui/staleVersion';
import './ui/styles/index.css';

// 新しい版の公開で古い版の分割ファイルが無くなっていたら、一度だけ読み込み直す（design.md 4.5）。
// 起動中の読み込み（共有モードの組み立て）も対象にするため、最初に入れる
installStaleVersionReload(window);

// データが消されにくくなるよう永続化を頼む（対応していなければ何もしない）
void requestPersistentStorage(typeof navigator === 'undefined' ? undefined : navigator.storage);

// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY がビルド時に両方あれば共有モード、どちらもなければローカルモード（9.10）。
// 開発サーバーで VITE_FAKE_SHARED=1 なら Supabase の代わりに偽物を使う共有モード（本番ビルドでは import.meta.env.DEV が
// false になり、この分岐ごと消える）
const runtimePromise =
  import.meta.env.DEV && import.meta.env.VITE_FAKE_SHARED === '1'
    ? import('./dev/fakeSharedRuntime').then((m) => m.createFakeAppRuntime())
    : createAppRuntime({ supabase: readSupabaseConfig(import.meta.env) });

void runtimePromise.then((runtime) => {
  if (runtime.mode === 'shared') void runtime.shared.session.start();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App runtime={runtime} />
      </ErrorBoundary>
    </StrictMode>,
  );
});
