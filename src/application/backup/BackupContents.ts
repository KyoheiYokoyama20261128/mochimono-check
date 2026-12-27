import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { Checklist } from '../../domain/checklist/Checklist';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import type { StampBook } from '../../domain/stamps/StampBook';

/**
 * バックアップに入れるもの（design.md 5.21）。
 * リスト以外の null は「ファイルに入っていない」（リストだけだった前のアプリのファイル）。復元ではその部分を変えない
 */
export interface BackupContents {
  readonly checklists: readonly Checklist[];
  readonly sources: readonly InfoSourceEntry[] | null;
  readonly settings: AdviceSettings | null;
  readonly stamps: StampBook | null;
}

/** 何が入っているか（確認ダイアログ・復元後の知らせ用）。null は「ファイルに入っていない」 */
export interface BackupSummary {
  readonly checklistCount: number;
  readonly sourceCount: number | null;
  readonly hasSettings: boolean;
  readonly stampCount: number | null;
}

export function summarizeBackup(c: BackupContents): BackupSummary {
  return {
    checklistCount: c.checklists.length,
    sourceCount: c.sources?.length ?? null,
    hasSettings: c.settings !== null,
    stampCount: c.stamps?.count ?? null,
  };
}

/** 保存先をまたいで、まとめて読む・まとめて置き換える（ローカル: RepositoryBackupStore、共有: SupabaseBackupStore） */
export interface BackupStore {
  load(): Promise<BackupContents>;
  /**
   * リスト・資料・設定は全部置き換え、スタンプは今あるものを消さずに足す（5.21）。null の部分は変えない。
   * 途中で失敗したら、何も変わっていない状態にして例外を投げる
   */
  restore(contents: BackupContents): Promise<void>;
}

/**
 * バックアップファイルの JSON との相互変換。
 * BackupService は infrastructure を import できない（依存の向き）ため、JSON の形式・移行・検証はこの裏に置き、
 * 実装（infrastructure/serialization/JsonBackupSerializer）を composition で注入する
 */
export interface BackupSerializer {
  serialize(contents: BackupContents, exportedAt: Date): string;
  /** 移行・検証して返す。1件でも不正なら例外を投げる */
  deserialize(json: string): BackupContents;
}
