import type { Checklist } from '../domain/checklist/Checklist';

/**
 * 全リストと保存形式（design.md 5.2 の JSON）との相互変換。
 * BackupService は infrastructure を import できない（依存の向き）ため、JSON の形式・移行・検証は
 * このインターフェースの裏に置き、実装（infrastructure/serialization/JsonChecklistSerializer）を
 * composition.ts で注入する。
 */
export interface ChecklistSerializer {
  /** 保存形式の JSON 文字列にする（exportedAt 付き） */
  serialize(checklists: readonly Checklist[], exportedAt: Date): string;

  /** JSON 文字列を移行・検証して全リストを返す。1件でも不正なら例外を投げる */
  deserialize(json: string): Checklist[];
}
