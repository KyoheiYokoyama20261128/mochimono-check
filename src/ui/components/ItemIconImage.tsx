import { itemIconOf } from '../item-icons/itemIcons';

interface Props {
  /** アイコンの ID。null・一覧に無い ID なら何も描画しない */
  iconId: string | null;
  /** large: チェック画面（56px）、small: 編集画面・アイコン欄（32px）、tile: アイコン選択のタイル */
  size: 'large' | 'small' | 'tile';
  className?: string;
}

/**
 * 持ち物のアイコン（design.md 5.7）。名前の補助なので alt="" で読み上げない。
 * 透過 PNG がダークモードでも見えるよう、明るい角丸のタイルの上に置く
 */
export function ItemIconImage({ iconId, size, className }: Props) {
  const icon = itemIconOf(iconId);
  if (icon === null) return null;
  return (
    <span className={`item-icon item-icon--${size}${className ? ` ${className}` : ''}`}>
      <img src={icon.url} alt="" draggable={false} decoding="async" />
    </span>
  );
}
