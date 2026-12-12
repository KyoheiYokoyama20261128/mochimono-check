// 保存形式の型（design.md 5.2・9.7・5.7・5.9・5.10・5.11・5.13）。localStorage とバックアップファイルで共用する。
// 現在はスキーマ v7。v1〜v6 の型は移行（migrations.ts）のテスト用に残す。

// ---- v7（1回だけスキップ。5.13） ----

export interface StorageRootV7 {
  schemaVersion: 7;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV7[];
}

export interface ChecklistDtoV7 extends Omit<ChecklistDtoV6, 'items'> {
  items: ItemDtoV7[];
}

export interface ItemDtoV7 extends ItemDtoV5 {
  /** 今回だけスキップした時刻（ISO 8601）。スキップしていなければ null。lastResetAt より後のときだけ有効 */
  skippedAt: string | null;
  /** スキップした人（第2段階）。スキップしていない・記録なしは null */
  skippedBy: string | null;
}

// ---- v6（リストの並び順。5.11） ----

export interface StorageRootV6 {
  schemaVersion: 6;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV6[];
}

export interface ChecklistDtoV6 extends ChecklistDtoV5 {
  /** 一覧（S1）での並び順（有限の数値。小さいほど上） */
  sortOrder: number;
}

// ---- v5（今回だけの持ち物。5.10） ----

export interface StorageRootV5 {
  schemaVersion: 5;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV5[];
}

export interface ChecklistDtoV5 extends Omit<ChecklistDtoV4, 'items'> {
  items: ItemDtoV5[];
}

export interface ItemDtoV5 extends ItemDtoV4 {
  /** 今回だけの持ち物の日付（"YYYY-MM-DD"。端末のタイムゾーンの年月日）。今回だけでなければ null。weekdays と両方は持たない */
  onlyOn: string | null;
}

// ---- v4（曜日ごとの持ち物。5.9） ----

export interface StorageRootV4 {
  schemaVersion: 4;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV4[];
}

export interface ChecklistDtoV4 extends Omit<ChecklistDtoV3, 'items'> {
  items: ItemDtoV4[];
}

export interface ItemDtoV4 extends ItemDtoV3 {
  /** 使う曜日（0=日〜6=土、昇順・重複なし・1〜6個）。毎日は null */
  weekdays: number[] | null;
}

// ---- v3（持ち物のアイコン。5.7） ----

export interface StorageRootV3 {
  schemaVersion: 3;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV3[];
}

export interface ChecklistDtoV3 extends Omit<ChecklistDtoV2, 'items'> {
  items: ItemDtoV3[];
}

export interface ItemDtoV3 extends ItemDtoV2 {
  /** アイコンの ID（例 'tshirt'）。なしは null */
  icon: string | null;
}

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
export type StorageRoot = StorageRootV7;
export type ChecklistDto = ChecklistDtoV7;
export type ItemDto = ItemDtoV7;
