import type { MemberId } from '../../domain/household/Member';
import { formatRelativeDateTime, formatTime, isSameLocalDay } from './formatRelativeDateTime';

/**
 * 持ち物の行の小さな表示（第2段階。design.md 9.12）。今日なら「7:30 パパ」、それ以外は「昨日 21:10 ママ」「11/25 8:00 ママ」。
 * 名前が null（記録なし・メンバー不明）なら日時だけ
 */
export function formatCheckCaption(at: Date, now: Date, name: string | null): string {
  const when = isSameLocalDay(at, now) ? formatTime(at) : formatRelativeDateTime(at, now);
  return name ? `${when} ${name}` : when;
}

/** 記録の by（メンバー ID）から表示名を引く。記録なし・名前が引けない（退会したメンバーなど）なら null */
export function memberNameOf(names: ReadonlyMap<MemberId, string> | null, by: MemberId | null): string | null {
  if (names === null || by === null) return null;
  return names.get(by) ?? null;
}
