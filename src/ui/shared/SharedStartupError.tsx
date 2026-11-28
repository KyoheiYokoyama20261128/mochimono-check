import { useState } from 'react';
import type { SharedRuntime } from '../../composition';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import { GatePage } from './GatePage';

/** 起動中（セッション・所属の確認中） */
export function SharedStarting() {
  return (
    <GatePage title="持ち物チェック">
      <StatusMessage>
        <p className="gate-muted" aria-busy="true">
          読み込み中…
        </p>
      </StatusMessage>
    </GatePage>
  );
}

/** E1 起動エラー（オフラインで起動したなど）。通信が戻ったら SharedAppGate が自動で再試行する */
export function SharedStartupError({ shared, error }: { shared: SharedRuntime; error: unknown }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await shared.session.retry();
    setBusy(false);
  };
  return (
    <GatePage title="持ち物チェック">
      <StatusMessage>
        <p role="alert">{errorMessage(error)}</p>
        <p className="gate-muted">インターネットにつながると、自動でもう一度読み込みます。</p>
        <button type="button" className="button button--primary" onClick={() => void retry()} disabled={busy}>
          再読み込み
        </button>
      </StatusMessage>
    </GatePage>
  );
}
