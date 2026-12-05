import type { Checklist, ChecklistId } from './Checklist';

/**
 * リストの保存先（第1段階: LocalStorage、第2段階: Supabase）。
 * 共有モードの実装は、通信できなければ OfflineError、サーバーの想定外のエラーなら RemoteServiceError を投げうる
 * （どちらも application/errors.ts。ドメインは import しない）。
 */
export interface ChecklistRepository {
  /** すべてのリストを取得（一覧の並び。compareChecklists：並び順 → 作成日時 → ID の昇順。design.md 5.11） */
  findAll(): Promise<Checklist[]>;

  /** 1件取得。存在しなければ null */
  findById(id: ChecklistId): Promise<Checklist | null>;

  /**
   * 新規・更新どちらもこれで保存（upsert）。持ち物も含めて集約単位で保存する。
   * 第2段階の実装は、保存の完了を待たずに saved を通知して画面を先に変える（保存中の findById は保存する内容を返す）。
   * 保存に失敗したら元の内容に戻して saved を通知し直し、エラーを投げる（design.md 9.13・Q16）
   */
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

  /**
   * 読み込み時に壊れたデータを読み飛ばしていたら、その報告を1回だけ返す（以後は null）。
   * 第2段階の Supabase 実装では常に null でよい。
   */
  takeSkippedDataReport(): Promise<SkippedDataReport | null>;
}

export type ChecklistChangeEvent =
  | { type: 'saved'; id: ChecklistId }
  | { type: 'deleted'; id: ChecklistId }
  | { type: 'replacedAll' };

/** 壊れていて読み飛ばしたデータがあった（design.md 5.2） */
export interface SkippedDataReport {
  /** 元のデータを退避（バックアップ）できたか */
  backedUp: boolean;
}

/**
 * 保存データがこのアプリより新しい形式（新しいバージョンのアプリで保存された）。
 * 新しいデータを上書きしないよう、リポジトリの読み書きはすべてこのエラーになる（design.md 5.2）。
 */
export class NewerDataVersionError extends Error {
  constructor(
    readonly schemaVersion: number,
    options?: { cause?: unknown },
  ) {
    super('新しいバージョンのデータです。アプリを再読み込みしてください', options);
    this.name = 'NewerDataVersionError';
  }
}
