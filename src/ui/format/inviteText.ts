import { LocalDate } from '../../domain/shared/LocalDate';
import { formatTime } from './formatRelativeDateTime';

/** 招待コードの有効期限「明日 7:30」（今日なら「今日 7:30」、それ以外は「11/30 7:30」）。端末ローカルの日付で判定する */
export function formatInviteExpiry(expiresAt: Date, now: Date): string {
  const day = LocalDate.fromDate(expiresAt);
  const today = LocalDate.fromDate(now);
  const time = formatTime(expiresAt);
  const diff = today.daysBetween(day);
  if (diff === 0) return `今日 ${time}`;
  if (diff === 1) return `明日 ${time}`;
  if (day.year !== today.year) return `${day.year}/${day.month}/${day.day} ${time}`;
  return `${day.month}/${day.day} ${time}`;
}

/** 「LINE などで送る」の文面（design.md 9.12 S6）。displayCode は表示用（K7Q-4MZ）、appUrl はアプリの URL */
export function inviteShareText(displayCode: string, appUrl: string): string {
  return `持ち物チェックの招待コード：${displayCode}（24時間有効）\n${appUrl}`;
}
