import { useId, useState, type FormEvent } from 'react';
import type { SharedSessionController } from '../../application/SharedSessionController';
import { TextField } from '../components/TextField';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { FormError, GateLead, GatePage } from './GatePage';

/** H2 世帯を作る（表示名を入力）。作れたら SharedAppGate が M1 またはアプリ本体に切り替える */
export function CreateHouseholdPage({ session, onBack }: { session: SharedSessionController; onBack: () => void }) {
  const formId = useId();
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNameError(null);
    setError(null);
    try {
      await session.createHousehold(name);
      return;
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid) setNameError(invalid.message);
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <GatePage
      title="世帯を作る"
      back={{ onBack, label: '戻る' }}
      actions={
        <button type="submit" form={formId} className="button button--primary" disabled={busy}>
          作る
        </button>
      }
    >
      <GateLead>あなたの表示名を決めてください。あとから設定画面で変えられます。</GateLead>
      <form id={formId} className="form" onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="表示名"
          value={name}
          onChange={setName}
          error={nameError}
          placeholder="パパ"
          hint="チェックした人として表示される名前です（10文字まで）"
        />
        <FormError message={error} />
      </form>
    </GatePage>
  );
}
