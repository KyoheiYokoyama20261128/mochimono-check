import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AuthService } from '../../application/auth/AuthService';
import { isCompleteOtpCode } from '../../domain/account/OtpCode';
import { TextField } from '../components/TextField';
import { validationErrorOf } from '../format/errorMessage';
import { loginErrorMessage } from '../format/loginErrorMessage';
import { resendRemainingSeconds } from '../format/resendCooldown';
import { FormError, GateLead, GatePage } from './GatePage';

interface Props {
  auth: AuthService;
  /** 正規化済みのメールアドレス */
  email: string;
  /** 最後にコードを送った時刻（再送の待ち時間の計算用） */
  sentAtMs: number;
  onResent: () => void;
  onChangeEmail: () => void;
}

/**
 * A2 ログイン（コード）。6桁そろったら自動で確かめる。ログインできたら SharedAppGate が次の画面に切り替える。
 * 入力欄は maxLength を付けない（空白入りの貼り付けも受けて、AuthService が正規化する）
 */
export function LoginCodePage({ auth, email, sentAtMs, onResent, onChangeEmail }: Props) {
  const formId = useId();
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remaining = useResendRemaining(sentAtMs);

  const verify = async (value: string) => {
    setBusy(true);
    setFieldError(null);
    setError(null);
    setNotice(null);
    try {
      await auth.verifyCode(email, value);
      return; // ログインできたらゲートが画面を切り替える
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid) setFieldError(invalid.message);
      else setError(loginErrorMessage(err, 'verify'));
    }
    setBusy(false);
  };

  const changeCode = (value: string) => {
    setCode(value);
    // 6桁そろったら（キーボード上の候補をタップしたときなど）自動で確かめる
    if (!busy && isCompleteOtpCode(value) && !isCompleteOtpCode(code)) void verify(value);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void verify(code);
  };

  const resend = async () => {
    setBusy(true);
    setFieldError(null);
    setError(null);
    setNotice(null);
    try {
      await auth.sendCode(email);
      onResent();
      setCode('');
      setNotice('コードを再送しました');
    } catch (err) {
      setError(loginErrorMessage(err, 'send'));
    }
    setBusy(false);
  };

  return (
    <GatePage
      title="コードを入力"
      back={{ onBack: onChangeEmail, label: '戻る' }}
      actions={
        <button type="submit" form={formId} className="button button--primary" disabled={busy}>
          ログイン
        </button>
      }
    >
      <GateLead>
        <span className="gate-email">{email}</span> に届いた6桁のコードを入力してください。
      </GateLead>
      <form id={formId} className="form" onSubmit={submit} noValidate>
        <TextField
          label="6桁のコード"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          enterKeyHint="go"
          variant="code"
          value={code}
          onChange={changeCode}
          error={fieldError}
          placeholder="123456"
        />
        <FormError message={error} />
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
      </form>
      <div className="gate-links">
        <button
          type="button"
          className="button button--secondary"
          onClick={() => void resend()}
          disabled={busy || remaining > 0}
        >
          {remaining > 0 ? `コードを再送する（${remaining}秒後）` : 'コードを再送する'}
        </button>
        <button type="button" className="button button--secondary" onClick={onChangeEmail} disabled={busy}>
          メールアドレスを変える
        </button>
      </div>
      <p className="gate-muted">メールが届かないときは、迷惑メールのフォルダも確かめてください。</p>
    </GatePage>
  );
}

/** 再送できるまでの残り秒数。0 になるまで1秒ごとに更新する */
function useResendRemaining(sentAtMs: number): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  // 再送した直後（sentAtMs が新しくなった直後）は nowMs が古いので、送った時刻より前にはしない
  const remaining = resendRemainingSeconds(sentAtMs, Math.max(nowMs, sentAtMs));
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining, nowMs]);
  return remaining;
}
