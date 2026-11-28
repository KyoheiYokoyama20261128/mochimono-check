// 保存形式の型（スキーマ v1、design.md 5.2）。localStorage とバックアップファイルで共用する。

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
export type StorageRoot = StorageRootV1;
export type ChecklistDto = ChecklistDtoV1;
export type ItemDto = ItemDtoV1;
