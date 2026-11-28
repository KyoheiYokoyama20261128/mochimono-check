// 保存形式の型（design.md 5.2・9.7）。localStorage とバックアップファイルで共用する。
// 現在はスキーマ v2。v1 の型は移行（migrations.ts）のテスト用に残す。

// ---- v2（第2段階: 誰がチェック／リセットしたか） ----

export interface StorageRootV2 {
  schemaVersion: 2;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV2[];
}

export interface ChecklistDtoV2 {
  id: string;
  name: string;
  lastResetAt: string | null;
  /** 最後にリセットした人（household_members.id）。記録なしは null */
  lastResetBy: string | null;
  createdAt: string;
  updatedAt: string;
  items: ItemDtoV2[];
}

export interface ItemDtoV2 {
  id: string;
  name: string;
  quantity: number;
  sortOrder: number;
  checkedAt: string | null;
  /** チェックした人（household_members.id）。未チェック・記録なしは null */
  checkedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---- v1（第1段階） ----

export interface StorageRootV1 {
  schemaVersion: 1;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV1[];
}

export interface ChecklistDtoV1 {
  id: string;
  name: string;
  lastResetAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: ItemDtoV1[];
}

export interface ItemDtoV1 {
  id: string;
  name: string;
  quantity: number;
  sortOrder: number;
  checkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 現在の保存形式 */
export type StorageRoot = StorageRootV2;
export type ChecklistDto = ChecklistDtoV2;
export type ItemDto = ItemDtoV2;
