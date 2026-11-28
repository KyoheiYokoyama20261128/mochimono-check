import { formatRelativeDateTime, isSameLocalDay } from '../format/formatRelativeDateTime';
import { ClockAlertIcon } from './icons';

interface Props {
  /** Checklist.lastCheckedAt() */
  at: Date | null;
  now: Date;
  /** 第2段階: チェックした人の名前（「パパ」など）。記録がなければ省略 */
  memberName?: string | null;
  compact?: boolean;
}

/**
 * 「最終チェック：昨日 21:30」。今日以外のチェックが残っているときは注意色＋アイコンで目立たせる
 * （リセットするかの判断材料。自動では外さない）。
 */
export function LastCheckedLabel({ at, now, memberName, compact = false }: Props) {
  if (at === null) {
    return <p className={`last-checked ${compact ? 'last-checked--compact' : ''}`}>まだチェックしていません</p>;
  }
  const stale = !isSameLocalDay(at, now);
  return (
    <p
      className={`last-checked ${stale ? 'last-checked--stale' : ''} ${compact ? 'last-checked--compact' : ''}`}
    >
      {stale && <ClockAlertIcon className="last-checked__icon" />}
      <span>
        最終チェック：<time dateTime={at.toISOString()}>{formatRelativeDateTime(at, now)}</time>
        {memberName ? `（${memberName}）` : ''}
      </span>
      {stale && !compact && <span className="visually-hidden">（今日のチェックではありません）</span>}
    </p>
  );
}
