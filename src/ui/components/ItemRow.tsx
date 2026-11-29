import { memo } from 'react';
import { CheckCircleIcon, EmptyCircleIcon } from './icons';
import { ItemIconImage } from './ItemIconImage';

interface Props {
  itemId: string;
  label: string;
  checked: boolean;
  onToggle: (itemId: string) => void;
  /** 第2段階: チェック済みのとき、ラベルの下に小さく「7:30 パパ」。省略時は第1段階と同じ表示 */
  caption?: string;
  /** 持ち物のアイコン（5.7）。なし・一覧に無い ID なら表示しない（空きも作らない） */
  icon?: string | null;
}

/**
 * チェック画面の持ち物1行。行全体がタップ領域。チェック済みは取り消し線＋アイコン＋薄い色（色だけに頼らない）。
 * [チェック印] [持ち物のアイコン] [名前・キャプション] の順
 */
export const ItemRow = memo(function ItemRow({ itemId, label, checked, onToggle, caption, icon = null }: Props) {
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
        <ItemIconImage iconId={icon} size="large" className="check-row__picture" />
        {caption ? (
          <span className="check-row__text">
            <span className="check-row__label">{label}</span>
            {/* 読み上げは「着替え ×3、7:30 パパ」 */}
            <span className="visually-hidden">、</span>
            <span className="check-row__caption">{caption}</span>
          </span>
        ) : (
          <span className="check-row__label">{label}</span>
        )}
      </button>
    </li>
  );
});
