import { useId, useState, type FormEvent } from 'react';
import type { AuthService } from '../../application/auth/AuthService';
import { TextField } from '../components/TextField';
import { validationErrorOf } from '../format/errorMessage';
import { loginErrorMessage } from '../format/loginErrorMessage';
import { FormError, GateLead, GatePage } from './GatePage';

interface Props {
  auth: AuthService;
  initialEmail: string;
  /** 送れたら、正規化したメールアドレスで A2 へ */
  onSent: (email: string) => void;
}

/** A1 ログイン（メールアドレス）。6桁のコードをメールで送る */
export function LoginEmailPage({ auth, initialEmail, onSent }: Props) {
  const formId = useId();
  const [email, setEmail] = useState(initialEmail);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFieldError(null);
    setError(null);
    try {
      onSent(await auth.sendCode(email));
      return;
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid) setFieldError(invalid.message);
      else setError(loginErrorMessage(err, 'send'));
    }
    setBusy(false);
  };

  return (
    <GatePage
      title="ログイン"
      actions={
        <button type="submit" form={formId} className="button button--primary" disabled={busy}>
          コードを送る
        </button>
      }
    >
      <GateLead>
        メールアドレスに6桁のコードを送ります。パスワードは不要です。
      </GateLead>
      <form id={formId} className="form" onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="メールアドレス"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          value={email}
          onChange={setEmail}
          error={fieldError}
          placeholder="example@example.com"
        />
        <FormError message={error} />
      </form>
      <p className="gate-muted">家族と同じリストを使うために、最初に一度だけログインします。</p>
    </GatePage>
  );
}
