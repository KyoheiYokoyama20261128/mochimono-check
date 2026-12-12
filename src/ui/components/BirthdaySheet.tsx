import { useId, useState, type FormEvent } from 'react';
import { BIRTHDAY_NAME_MAX_LENGTH, type Birthday } from '../../domain/advice/birthdays';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { Modal } from './Modal';
import { TextField } from './TextField';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 保存。失敗したら例外を投げる（ValidationError はシートの中に表示する） */
  onSubmit: (birthday: Birthday) => Promise<void>;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/** お誕生日を足すシート（S5 上。design-advice.md 5.3b・Q-A46）。年は聞かない */
export function BirthdaySheet({ open, onClose, onSubmit }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {/* 開くたびに空の入力から始める */}
      {open && <BirthdayForm titleId={titleId} onClose={onClose} onSubmit={onSubmit} />}
    </Modal>
  );
}

function BirthdayForm({ titleId, onClose, onSubmit }: Omit<Props, 'open'> & { titleId: string }) {
  const [name, setName] = useState('');
  const [month, setMonth] = useState(1);
  const [day, setDay] = useState(1);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const monthId = useId();
  const dayId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameError(null);
    setError(null);
    try {
      await onSubmit({ name, month, day });
      return;
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid?.field === 'birthdayName') setNameError(invalid.message);
      else setError(invalid ? invalid.message : errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        お誕生日を登録
      </h2>
      <TextField
        label="名前"
        value={name}
        onChange={setName}
        error={nameError}
        placeholder="さくらちゃん"
        hint={`呼び方のまま表示します（${BIRTHDAY_NAME_MAX_LENGTH}文字まで）`}
        autoFocus
      />
      <div className="birthday-date">
        <div className="field">
          <label className="field__label" htmlFor={monthId}>
            月
          </label>
          <select id={monthId} className="field__input" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}月
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={dayId}>
            日
          </label>
          <select id={dayId} className="field__input" value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}日
              </option>
            ))}
          </select>
        </div>
      </div>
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
          登録
        </button>
      </div>
    </form>
  );
}
