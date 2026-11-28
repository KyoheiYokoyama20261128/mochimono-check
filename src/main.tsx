import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createAppRuntime } from './composition';
import { readSupabaseConfig } from './infrastructure/supabase/config';
import { requestPersistentStorage } from './infrastructure/persistentStorage';
import './ui/styles/index.css';

// データが消されにくくなるよう永続化を頼む（対応していなければ何もしない）
void requestPersistentStorage(typeof navigator === 'undefined' ? undefined : navigator.storage);

// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY がビルド時に両方あれば共有モード、どちらもなければローカルモード（9.10）
void createAppRuntime({ supabase: readSupabaseConfig(import.meta.env) }).then((runtime) => {
  if (runtime.mode === 'shared') void runtime.shared.session.start();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App runtime={runtime} />
    </StrictMode>,
  );
});
