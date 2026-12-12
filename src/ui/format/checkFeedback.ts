import type { Checklist } from '../../domain/checklist/Checklist';
import type { ItemId } from '../../domain/checklist/Item';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { SoundKind } from '../../application/SoundFeedback';

/**
 * 準備OKになった瞬間か（design.md 4.6・5.13・5.16）。画面に出す準備OK（isReadyThisRound。前回の準備のままの準備OKは
 * 準備OKでないとみなす）が、before では false で after では true。チェック・スキップのどちらでも使う
 * - day: チェック画面の対象日 / roundStart: その区切り（checklistRoundStart(day)）
 */
export function becameReady(before: Checklist, after: Checklist, day: LocalDate, roundStart: Date): boolean {
  return after.isReadyThisRound(day, roundStart) && !before.isReadyThisRound(day, roundStart);
}

/**
 * 持ち物をタップしたあとに鳴らす効果音を決める（design.md 4.6）。ドメインの問い合わせだけを使う表示専用の判断。
 * - before: タップしたときに画面に出ていたリスト / after: toggleItem が返した保存後のリスト
 * - 外した（after で未チェック）→ null（鳴らさない）
 * - そのチェックで準備OKになった（becameReady）→ 'ready'
 * - それ以外のチェック → 'check'（対象日に使わない持ち物をチェックしても準備OKにはならない。design.md 5.9）
 */
export function checkFeedback(
  before: Checklist,
  after: Checklist,
  itemId: ItemId,
  day: LocalDate,
  roundStart: Date,
): SoundKind | null {
  if (!after.items.some((item) => item.id === itemId)) return null;
  if (!after.isItemChecked(itemId)) return null;
  if (becameReady(before, after, day, roundStart)) return 'ready';
  return 'check';
}
