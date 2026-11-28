import { memo } from 'react';
import { CheckCircleIcon, EmptyCircleIcon } from './icons';

interface Props {
  itemId: string;
  label: string;
  checked: boolean;
  onToggle: (itemId: string) => void;
}

/** チェック画面の持ち物1行。行全体がタップ領域。チェック済みは取り消し線＋アイコン＋薄い色（色だけに頼らない） */
export const ItemRow = memo(function ItemRow({ itemId, label, checked, onToggle }: Props) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        className={`check-row ${checked ? 'check-row--checked' : ''}`}
        onClick={() => onToggle(itemId)}
      >
        <span className="check-row__icon">{checked ? <CheckCircleIcon /> : <EmptyCircleIcon />}</span>
        <span className="check-row__label">{label}</span>
      </button>
    </li>
  );
});
