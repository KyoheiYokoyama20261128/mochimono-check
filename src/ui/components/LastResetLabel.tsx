import { formatRelativeDateTime } from '../format/formatRelativeDateTime';

interface Props {
  /** Checklist.lastReset().at */
  at: Date;
  now: Date;
  /** リセットした人の名前。記録がなければ省略 */
  memberName: string | null;
}

/** 「リセット：今日 6:50（ママ）」（第2段階の共有モードだけで出す。design.md 9.12） */
export function LastResetLabel({ at, now, memberName }: Props) {
  return (
    <p className="last-reset">
      リセット：<time dateTime={at.toISOString()}>{formatRelativeDateTime(at, now)}</time>
      {memberName ? `（${memberName}）` : ''}
    </p>
  );
}
