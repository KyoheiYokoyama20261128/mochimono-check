import { useId } from 'react';

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** ドメインの ValidationError の文言をそのまま表示する */
  error?: string | null;
  autoFocus?: boolean;
  placeholder?: string;
}

/** 名前の入力欄（iOS で拡大されないよう文字は 17px 以上） */
export function TextField({ label, value, onChange, error, autoFocus = false, placeholder }: Props) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <input
        id={id}
        className={`field__input ${error ? 'field__input--invalid' : ''}`}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        enterKeyHint="done"
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        data-autofocus={autoFocus ? '' : undefined}
      />
      {error && (
        <p id={errorId} className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
