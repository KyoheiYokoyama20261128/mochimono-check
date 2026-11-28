import { useId, useState, type FormEvent } from 'react';
import type { SharedSessionController } from '../../application/SharedSessionController';
import { TextField } from '../components/TextField';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { FormError, GateLead, GatePage } from './GatePage';

/** H3 招待コードで参加（招待コードと表示名）。参加できたら SharedAppGate がアプリ本体に切り替える */
export function JoinHouseholdPage({ session, onBack }: { session: SharedSessionController; onBack: () => void }) {
  const formId = useId();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ inviteCode?: string; displayName?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFieldErrors({});
    setError(null);
    try {
      await session.joinHousehold(code, name);
      return;
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid?.field === 'inviteCode') setFieldErrors({ inviteCode: invalid.message });
      else if (invalid?.field === 'displayName') setFieldErrors({ displayName: invalid.message });
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <GatePage
      title="招待コードで参加"
      back={{ onBack, label: '戻る' }}
      actions={
        <button type="submit" form={formId} className="button button--primary" disabled={busy}>
          参加する
        </button>
      }
    >
      <GateLead>家族から受け取った招待コードと、あなたの表示名を入力してください。</GateLead>
      <form id={formId} className="form" onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="招待コード"
          value={code}
          onChange={setCode}
          error={fieldErrors.inviteCode}
          placeholder="K7Q-4MZ"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          variant="code"
        />
        <TextField
          label="表示名"
          value={name}
          onChange={setName}
          error={fieldErrors.displayName}
          placeholder="ママ"
          hint="チェックした人として表示される名前です（10文字まで）"
        />
        <FormError message={error} />
      </form>
    </GatePage>
  );
}
