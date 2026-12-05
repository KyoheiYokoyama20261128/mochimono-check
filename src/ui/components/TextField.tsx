import { useId, type HTMLAttributes, type InputHTMLAttributes } from 'react';

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** ドメインの ValidationError の文言をそのまま表示する */
  error?: string | null;
  autoFocus?: boolean;
  placeholder?: string;
  /** 入力欄の下に出す説明（「チェックした人として表示される名前です」など） */
  hint?: string;
  /** 入力欄の下に出す注意（「同じ名前の持ち物がすでにあります」など）。エラーと違い、保存は止めない */
  warning?: string | null;
  /** 以下は第2段階のログイン・招待コードの入力欄用。省略時は第1段階と同じ（text・autoComplete="off"・enterKeyHint="done"） */
  type?: 'text' | 'email';
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
  autoCapitalize?: string;
  autoCorrect?: 'on' | 'off';
  spellCheck?: boolean;
  pattern?: string;
  enterKeyHint?: InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  /** 招待コード・ログインのコードなど、大きく等幅で見せる入力欄 */
  variant?: 'code';
}

/** 名前の入力欄（iOS で拡大されないよう文字は 17px 以上） */
export function TextField({
  label,
  value,
  onChange,
  error,
  autoFocus = false,
  placeholder,
  hint,
  warning,
  type = 'text',
  inputMode,
  autoComplete = 'off',
  autoCapitalize,
  autoCorrect,
  spellCheck,
  pattern,
  enterKeyHint = 'done',
  variant,
}: Props) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const warningId = `${id}-warning`;
  const describedBy = [hint ? hintId : null, warning ? warningId : null, error ? errorId : null]
    .filter((v) => v !== null)
    .join(' ');
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <input
        id={id}
        className={`field__input ${variant === 'code' ? 'field__input--code' : ''} ${error ? 'field__input--invalid' : ''}`}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        enterKeyHint={enterKeyHint}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        pattern={pattern}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        data-autofocus={autoFocus ? '' : undefined}
      />
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {warning && (
        <p id={warningId} className="field__warning">
          {warning}
        </p>
      )}
      {error && (
        <p id={errorId} className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
