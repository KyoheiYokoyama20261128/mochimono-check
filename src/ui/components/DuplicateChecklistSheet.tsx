import { useId, useState, type FormEvent } from 'react';
import { defaultDuplicateName, type Checklist } from '../../domain/checklist/Checklist';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useServices } from '../ServiceContext';
import { Modal } from './Modal';
import { TextField } from './TextField';

interface Props {
  open: boolean;
  /** 複製するリスト */
  source: Checklist;
  onClose: () => void;
  onDuplicated: (checklist: Checklist) => void;
}

/** D5 リストの複製シート（design.md 5.5） */
export function DuplicateChecklistSheet({ open, source, onClose, onDuplicated }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      <DuplicateForm titleId={titleId} source={source} onClose={onClose} onDuplicated={onDuplicated} />
    </Modal>
  );
}

function DuplicateForm({ titleId, source, onClose, onDuplicated }: Omit<Props, 'open'> & { titleId: string }) {
  const { checklistService } = useServices();
  const leaveIfGone = useLeaveOnListNotFound();
  // 開くたびに描画し直されるので、そのときの名前から既定の名前を作る
  const [name, setName] = useState(() => defaultDuplicateName(source.name));
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameError(null);
    setError(null);
    try {
      onDuplicated(await checklistService.duplicateChecklist(source.id, name));
    } catch (err) {
      if (leaveIfGone(err)) return;
      const invalid = validationErrorOf(err);
      if (invalid) setNameError(invalid.message);
      else setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        リストを複製
      </h2>
      <p className="modal__message">持ち物と並び順をコピーします。チェックはすべて外れた状態になります。</p>
      <TextField label="新しいリストの名前" value={name} onChange={setName} error={nameError} />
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
          複製する
        </button>
      </div>
    </form>
  );
}
