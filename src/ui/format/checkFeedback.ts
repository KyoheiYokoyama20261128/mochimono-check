import type { Checklist } from '../../domain/checklist/Checklist';
import type { ItemId } from '../../domain/checklist/Item';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { SoundKind } from '../../application/SoundFeedback';

/**
 * 持ち物をタップしたあとに鳴らす効果音を決める（design.md 4.6）。ドメインの問い合わせだけを使う表示専用の判断。
 * - before: タップしたときに画面に出ていたリスト / after: toggleItem が返した保存後のリスト
 * - 外した（after で未チェック）→ null（鳴らさない）
 * - そのチェックで準備OKになった（day の持ち物で、before は準備OKでなく after は準備OK）→ 'ready'
 * - それ以外のチェック → 'check'（対象日に使わない持ち物をチェックしても準備OKにはならない。design.md 5.9）
 */
export function checkFeedback(before: Checklist, after: Checklist, itemId: ItemId, day: LocalDate): SoundKind | null {
  if (!after.items.some((item) => item.id === itemId)) return null;
  if (!after.isItemChecked(itemId)) return null;
  if (after.isReady(day) && !before.isReady(day)) return 'ready';
  return 'check';
}
