import { useId, useState, type FormEvent } from 'react';
import type { Checklist } from '../../domain/checklist/Checklist';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { useServices } from '../ServiceContext';
import { Modal } from './Modal';
import { TextField } from './TextField';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (checklist: Checklist) => void;
}

/** D1 リスト作成シート */
export function CreateChecklistSheet({ open, onClose, onCreated }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      <CreateForm titleId={titleId} onClose={onClose} onCreated={onCreated} />
    </Modal>
  );
}

function CreateForm({ titleId, onClose, onCreated }: Omit<Props, 'open'> & { titleId: string }) {
  const { checklistService } = useServices();
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameError(null);
    setError(null);
    try {
      onCreated(await checklistService.createChecklist(name));
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid) setNameError(invalid.message);
      else setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        リストを作成
      </h2>
      <TextField label="リスト名" value={name} onChange={setName} error={nameError} placeholder="例：保育園" autoFocus />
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
          作成
        </button>
      </div>
    </form>
  );
}
