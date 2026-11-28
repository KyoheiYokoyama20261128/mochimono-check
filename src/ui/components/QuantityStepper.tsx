import { QUANTITY_MAX, QUANTITY_MIN } from '../../domain/checklist/validation';
import { MinusIcon, PlusIcon } from './icons';

interface Props {
  value: number;
  onChange: (value: number) => void;
  labelId: string;
}

/** 数量の −／＋。範囲（ドメインの定数）の端ではボタンを無効にする */
export function QuantityStepper({ value, onChange, labelId }: Props) {
  return (
    <div className="stepper" role="group" aria-labelledby={labelId}>
      <button
        type="button"
        className="icon-button stepper__button"
        onClick={() => onChange(value - 1)}
        disabled={value <= QUANTITY_MIN}
        aria-label="数量を減らす"
      >
        <MinusIcon />
      </button>
      <output className="stepper__value" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        className="icon-button stepper__button"
        onClick={() => onChange(value + 1)}
        disabled={value >= QUANTITY_MAX}
        aria-label="数量を増やす"
      >
        <PlusIcon />
      </button>
    </div>
  );
}
