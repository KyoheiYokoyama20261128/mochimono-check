import { useId, useState } from 'react';
import { errorMessage } from '../format/errorMessage';
import { Modal } from './Modal';

export interface SkipTarget {
  itemId: string;
  label: string;
  skipped: boolean;
}

interface Props {
  /** null なら閉じている */
  target: SkipTarget | null;
  onClose: () => void;
  /** スキップする・やめる。失敗したら例外を投げる（シートにエラーを出す） */
  onSkip: (itemId: string) => Promise<void>;
  onUnskip: (itemId: string) => Promise<void>;
}

/** 持ち物を長押ししたときのシート（design.md 5.13）。今回はスキップ／スキップをやめる */
export function SkipSheet({ target, onClose, onSkip, onUnskip }: Props) {
  const titleId = useId();
  return (
    <Modal open={target !== null} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {target !== null && <SkipMenu key={target.itemId} titleId={titleId} target={target} onClose={onClose} onSkip={onSkip} onUnskip={onUnskip} />}
    </Modal>
  );
}

function SkipMenu({ titleId, target, onClose, onSkip, onUnskip }: Omit<Props, 'target'> & { titleId: string; target: SkipTarget }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: (itemId: string) => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action(target.itemId);
      return;
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="sheet-form">
      <h2 id={titleId} className="modal__title">
        {target.label}
      </h2>
      <p className="skip-sheet__note">
        {target.skipped
          ? 'いまは「今回なし」です。スキップをやめると、また準備OKの数に入ります。'
          : '今回だけ持って行かないときに。準備OKの数から外れ、次のリセットで元に戻ります。'}
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onClose} disabled={busy}>
          キャンセル
        </button>
        {target.skipped ? (
          <button type="button" className="button button--primary" onClick={() => void run(onUnskip)} disabled={busy} data-autofocus>
            スキップをやめる
          </button>
        ) : (
          <button type="button" className="button button--primary" onClick={() => void run(onSkip)} disabled={busy} data-autofocus>
            今回はスキップ
          </button>
        )}
      </div>
    </div>
  );
}
