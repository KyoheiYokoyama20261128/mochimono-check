import { useId, useState } from 'react';
import { errorMessage } from '../format/errorMessage';

interface Props {
  label: string;
  /** スイッチの下の説明 */
  description: string;
  /** 保存されている値。null は読み込み中（押せない） */
  value: boolean | null;
  /** 保存する。失敗したら例外を投げる（スイッチは元に戻り、エラーを出す） */
  onChange: (next: boolean) => Promise<unknown>;
}

/** 押すとすぐ保存する設定のスイッチ1つ。保存が終わるまでは押した値を見せる（保存後は設定の通知で value が変わる） */
export function SettingSwitch({ label, description, value, onChange }: Props) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const descriptionId = useId();
  const shown = pending ?? value;

  const change = (next: boolean) => {
    setError(null);
    setPending(next);
    onChange(next)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setPending(null));
  };

  return (
    <div className="setting-switch">
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">{label}</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          aria-describedby={descriptionId}
          checked={shown ?? false}
          disabled={shown === null}
          onChange={(e) => change(e.currentTarget.checked)}
        />
      </label>
      <p id={descriptionId} className="card__text">
        {description}
      </p>
      {error && (
        <p className="form-error form-error--block" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
