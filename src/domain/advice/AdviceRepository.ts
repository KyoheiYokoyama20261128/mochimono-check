import type { LocalDate } from '../shared/LocalDate';
import type { Advice } from './Advice';

/**
 * アドバイスの保存先（ローカル: localStorage、共有: Supabase の daily_advices。design-advice.md 2.4・2.6）。
 * キーはリスト・対象日。共有モードの実装は OfflineError / RemoteServiceError を投げうる
 */
export interface AdviceRepository {
  /** そのリスト・対象日の保存済み。無ければ null */
  find(checklistId: string, date: LocalDate): Promise<Advice | null>;

  /** 対象日の保存済みの一覧（管理画面 S8 用） */
  findByDate(date: LocalDate): Promise<Advice[]>;

  /** 無ければ保存して返す。すでにあれば（相手が先に保存していれば）保存済みを返す */
  saveIfAbsent(advice: Advice): Promise<Advice>;

  /**
   * 作り直し: 置き換えて返す。回数は保存済みの回数 + 1（無ければ 0）。
   * 上限を超えるなら RegenerationLimitError（何も変えない）
   */
  replace(advice: Advice, limit: number): Promise<Advice>;

  /** 変更（自分・別タブ・相手の保存）の通知。戻り値で解除 */
  subscribe(listener: () => void): () => void;
}
