import { useEffect, useState } from 'react';
import type { SharedRuntime } from '../../composition';
import { CloudUploadIcon } from '../components/icons';
import { errorMessage } from '../format/errorMessage';
import { FormError, GateLead, GatePage } from './GatePage';
import { SharedStarting } from './SharedStartupError';

/**
 * M1 共有に移す確認（design.md 9.11）。世帯を作った直後（justCreated）に1回だけ出す。
 * ローカルにリストがない・すでに移した／断ったときは何も出さずにアプリ本体へ進む。
 * 閉じたら session.finishLocalUpload() で justCreated を外し、SharedAppGate がアプリ本体を出す
 */
export function LocalUploadPrompt({ shared }: { shared: SharedRuntime }) {
  const [offer, setOffer] = useState<{ checklistCount: number } | null | 'loading'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void shared.household.localUploadOffer().then((result) => {
      if (!active) return;
      if (result === null) shared.session.finishLocalUpload();
      else setOffer(result);
    });
    return () => {
      active = false;
    };
  }, [shared]);

  if (offer === 'loading' || offer === null) return <SharedStarting />;

  const upload = async () => {
    setBusy(true);
    setError(null);
    try {
      await shared.household.uploadLocalChecklists();
      shared.session.finishLocalUpload();
      return;
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  };

  const skip = () => {
    shared.household.dismissLocalUploadOffer();
    shared.session.finishLocalUpload();
  };

  return (
    <GatePage
      title="共有に移す"
      actions={
        <>
          <button type="button" className="button button--secondary bottom-bar__narrow" onClick={skip} disabled={busy}>
            移さない
          </button>
          <button type="button" className="button button--primary" onClick={() => void upload()} disabled={busy}>
            <CloudUploadIcon />
            {error === null ? '移す' : 'もう一度'}
          </button>
        </>
      }
    >
      <div className="gate-hero">
        <CloudUploadIcon className="gate-hero__icon" width={48} height={48} />
        <h2 className="gate-hero__title">この端末のリスト（{offer.checklistCount}件）を共有に移しますか？</h2>
      </div>
      <GateLead>
        移すと、世帯のメンバー（家族）も同じリストを見てチェックできます。移したあとも、この端末のデータは消えません。
      </GateLead>
      <p className="gate-muted">あとからでも、アプリの設定の「この端末のリストを共有に移す」から移せます。</p>
      <FormError message={error} />
    </GatePage>
  );
}
