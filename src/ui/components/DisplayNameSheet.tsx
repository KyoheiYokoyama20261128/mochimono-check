import { useId, useState, type FormEvent } from 'react';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { Modal } from './Modal';
import { TextField } from './TextField';

interface Props {
  open: boolean;
  currentName: string;
  onClose: () => void;
  /** 保存。失敗したら例外を投げる（ValidationError は入力欄に表示する） */
  onSubmit: (name: string) => Promise<void>;
}

/** D4 表示名の変更シート（第2段階。S5 上） */
export function DisplayNameSheet({ open, currentName, onClose, onSubmit }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      <DisplayNameForm titleId={titleId} currentName={currentName} onClose={onClose} onSubmit={onSubmit} />
    </Modal>
  );
}

function DisplayNameForm({ titleId, currentName, onClose, onSubmit }: Omit<Props, 'open'> & { titleId: string }) {
  const [name, setName] = useState(currentName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameError(null);
    setError(null);
    try {
      await onSubmit(name);
      return;
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid) setNameError(invalid.message);
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        表示名を変える
      </h2>
      <TextField
        label="表示名"
        value={name}
        onChange={setName}
        error={nameError}
        placeholder="パパ"
        hint="チェックした人として表示される名前です（10文字まで）"
        autoFocus
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onClose} disabled={busy}>
          キャンセル
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          保存
        </button>
      </div>
    </form>
  );
}
