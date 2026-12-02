import type { InfoLibrary } from './InfoLibrary';
import type { InfoSourceEntry } from './InfoSourceEntry';

/** 登録情報の保存先（ローカル: localStorage、共有: Supabase。design-advice.md 1.1） */
export interface InfoRepository {
  load(): Promise<InfoLibrary>;
  /** 資料1件を保存。同じ id があれば項目ごと置き換える。途中で失敗したら何も変えない */
  saveSource(entry: InfoSourceEntry): Promise<void>;
  /** 削除（項目も）。存在しなくてもエラーにしない */
  deleteSource(sourceId: string): Promise<void>;
  /**
   * 変更通知。ローカル: 自分の保存と別タブ（storage イベント）。
   * 共有: 自分の保存と Supabase Realtime（相手の登録・削除）。通知を受けたら UI は load し直す
   */
  subscribe(listener: () => void): () => void;
}
