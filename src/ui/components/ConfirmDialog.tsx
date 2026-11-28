import { useId, useState } from 'react';
import { errorMessage } from '../format/errorMessage';
import { Modal } from './Modal';

interface Props {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  /** 削除・リセットなど元に戻せない操作なら true（赤いボタン） */
  danger?: boolean;
  /** 失敗したら例外を投げる。エラーはダイアログ内に表示する */
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

/** 削除・リセット・復元の確認ダイアログ（D3） */
export function ConfirmDialog({ open, title, message, confirmLabel, danger = false, onConfirm, onCancel }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onCancel} variant="dialog" labelledBy={titleId} closeOnBackdrop={false}>
      <ConfirmContent
        titleId={titleId}
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        danger={danger}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </Modal>
  );
}

function ConfirmContent({
  titleId,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: Omit<Props, 'open'> & { titleId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <>
      <h2 id={titleId} className="modal__title">
        {title}
      </h2>
      {message && <p className="modal__message">{message}</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onCancel} disabled={busy}>
          キャンセル
        </button>
        <button
          type="button"
          className={`button ${danger ? 'button--danger' : 'button--primary'}`}
          onClick={() => void confirm()}
          disabled={busy}
        >
          {confirmLabel}
        </button>
      </div>
    </>
  );
}
