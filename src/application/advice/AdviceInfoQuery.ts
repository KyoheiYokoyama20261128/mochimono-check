import type { AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import type { LocalDate } from '../../domain/shared/LocalDate';

export interface AdviceInfo {
  /** 対象日の情報（自分向けの語で絞り込み・重複のまとめ済み。資料の並び） */
  entries: AdviceEntry[];
  /** 対象日の月の「今月のお知らせ」（日付のない項目） */
  notices: AdviceEntry[];
}

/** どの情報を使うか（リストごとの設定から作る） */
export interface AdviceInfoFilter {
  /** そのリストで使う自分向けの語 */
  audience: AudienceKeywords;
  /** そのリストで使う資料か */
  usesSource: (sourceId: string) => boolean;
}

/** アドバイスの材料にする登録情報（実装は登録情報の機能。登録情報が無いうちは NO_ADVICE_INFO） */
export interface AdviceInfoQuery {
  infoFor(date: LocalDate, filter: AdviceInfoFilter): Promise<AdviceInfo>;
}

export const NO_ADVICE_INFO: AdviceInfoQuery = Object.freeze({
  infoFor: async () => ({ entries: [], notices: [] }),
});
