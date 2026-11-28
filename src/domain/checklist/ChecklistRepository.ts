import type { Checklist, ChecklistId } from './Checklist';

export interface ChecklistRepository {
  /** すべてのリストを取得（並び順は作成日時の昇順） */
  findAll(): Promise<Checklist[]>;

  /** 1件取得。存在しなければ null */
  findById(id: ChecklistId): Promise<Checklist | null>;

  /** 新規・更新どちらもこれで保存（upsert）。持ち物も含めて集約単位で保存する */
  save(checklist: Checklist): Promise<void>;

  /** 削除。存在しなくてもエラーにしない */
  delete(id: ChecklistId): Promise<void>;

  /** 全リストを置き換える（バックアップの読み込み用）。途中で失敗したら元の状態を保つ */
  replaceAll(checklists: Checklist[]): Promise<void>;

  /**
   * 変更通知の購読。戻り値は購読解除関数。
   * 第1段階: 同じ端末の別タブ（storage イベント）と自分自身の save/delete で通知
   * 第2段階: Supabase Realtime でパートナー端末の変更も通知
   */
  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void;
}

export type ChecklistChangeEvent =
  | { type: 'saved'; id: ChecklistId }
  | { type: 'deleted'; id: ChecklistId }
  | { type: 'replacedAll' };
