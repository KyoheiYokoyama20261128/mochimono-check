import { memo } from 'react';
import { useLongPress } from '../hooks/useLongPress';
import { CheckCircleIcon, EmptyCircleIcon, SkipCircleIcon } from './icons';
import { ItemIconImage } from './ItemIconImage';

/** スキップした持ち物の印（design.md 5.13） */
export const SKIPPED_MARK = '今回なし';

interface Props {
  itemId: string;
  label: string;
  checked: boolean;
  onToggle: (itemId: string) => void;
  /** 第2段階: チェック済み・スキップ中のとき、ラベルの下に小さく「7:30 パパ」。省略時は第1段階と同じ表示 */
  caption?: string | undefined;
  /** 持ち物のアイコン（5.7）。なし・一覧に無い ID なら表示しない（空きも作らない） */
  icon?: string | null;
  /** 使う日の印。曜日付きは「月曜」「平日」（5.9）、今回だけの持ち物は「今回だけ」（5.10）。毎日の持ち物は省略 */
  dayMark?: string | undefined;
  /**
   * 対象日に使わない持ち物なら、読み上げの補足「（明日は使いません）」（5.9）。行を薄く表示する。
   * タップしてチェックはできる（数えないだけ）
   */
  notNeededNote?: string | undefined;
  /** 今回だけスキップ中（5.13）。スキップの印と「今回なし」を出し、行を薄くする。タップするとチェックになる */
  skipped?: boolean;
  /** 長押し（5.13）。省略（子どもモードなど）なら長押ししても何もしない */
  onLongPress?: ((itemId: string) => void) | undefined;
}

/**
 * チェック画面の持ち物1行。行全体がタップ領域。チェック済みは取り消し線＋アイコン＋薄い色（色だけに頼らない）。
 * [チェック印] [持ち物のアイコン] [名前（曜日の印）・キャプション] の順。
 * 長押しでスキップのシートを開く（長押しのあとに指を離してもチェックしない）
 */
export const ItemRow = memo(function ItemRow({
  itemId,
  label,
  checked,
  onToggle,
  caption,
  icon = null,
  dayMark,
  notNeededNote,
  skipped = false,
  onLongPress,
}: Props) {
  const { handlers, consumeClick } = useLongPress(onLongPress === undefined ? undefined : () => onLongPress(itemId));
  const classes = [
    'check-row',
    checked ? 'check-row--checked' : '',
    skipped ? 'check-row--skipped' : '',
    notNeededNote ? 'check-row--not-needed' : '',
  ]
    .filter((c) => c !== '')
    .join(' ');
  // 読み上げは「シーツ、月曜、今回なし（明日は使いません）、7:30 パパ」
  const labelContent = (
    <span className="check-row__label">
      {label}
      {dayMark && (
        <>
          <span className="visually-hidden">、</span>
          <span className="weekday-mark">{dayMark}</span>
        </>
      )}
      {skipped && (
        <>
          <span className="visually-hidden">、</span>
          <span className="skip-mark">{SKIPPED_MARK}</span>
        </>
      )}
      {notNeededNote && <span className="visually-hidden">{notNeededNote}</span>}
    </span>
  );
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        className={classes}
        {...handlers}
        onClick={() => {
          if (consumeClick()) return;
          onToggle(itemId);
        }}
      >
        <span className="check-row__icon">
          {checked ? <CheckCircleIcon /> : skipped ? <SkipCircleIcon /> : <EmptyCircleIcon />}
        </span>
        <ItemIconImage iconId={icon} size="large" className="check-row__picture" />
        {caption ? (
          <span className="check-row__text">
            {labelContent}
            <span className="visually-hidden">、</span>
            <span className="check-row__caption">{caption}</span>
          </span>
        ) : (
          labelContent
        )}
      </button>
    </li>
  );
});
