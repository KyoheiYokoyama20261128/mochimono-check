import type { ReactNode } from 'react';
import type { SharedRuntime } from '../../composition';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';

/*
 * ゲートの各画面の仮の実装（9.16 ステップ6）。ステップ7・9 で LoginEmailPage（A1）・LoginCodePage（A2）・
 * HouseholdChoicePage（H1〜H3）・SharedStartupError（E1）・LocalUploadPrompt（M1）に置き換える。
 * SharedAppGate の GateScreens と同じ props を受け取る。
 */

function GatePage({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <PageHeader title="持ち物チェック" />
      <main className="page__content">
        <StatusMessage>{children}</StatusMessage>
      </main>
    </div>
  );
}

export function StartingPlaceholder() {
  return (
    <GatePage>
      <p>読み込み中…</p>
    </GatePage>
  );
}

export function SignedOutPlaceholder() {
  return (
    <GatePage>
      <p>ログイン（準備中）</p>
      <p>メールに届く6桁のコードでログインする画面をここに出します。</p>
    </GatePage>
  );
}

export function NeedsHouseholdPlaceholder({ shared, email }: { shared: SharedRuntime; email: string }) {
  return (
    <GatePage>
      <p>{email} でログインしています。</p>
      <p>世帯の準備（準備中）</p>
      <button type="button" className="button button--secondary" onClick={() => void shared.auth.signOut()}>
        ログアウト
      </button>
    </GatePage>
  );
}

export function StartupErrorPlaceholder({ shared, error }: { shared: SharedRuntime; error: unknown }) {
  return (
    <GatePage>
      <p>{errorMessage(error)}</p>
      <button type="button" className="button button--secondary" onClick={() => void shared.session.retry()}>
        再読み込み
      </button>
    </GatePage>
  );
}
