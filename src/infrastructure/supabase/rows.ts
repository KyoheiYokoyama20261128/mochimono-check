/** Supabase（PostgREST）の行の形（列名どおりのスネークケース。日時は ISO 8601 文字列。design.md 9.3・9.9） */

export interface ChecklistRow {
  id: string;
  household_id: string;
  name: string;
  last_reset_at: string | null;
  last_reset_by: string | null;
  /** 一覧（S1）での並び順（design.md 5.11） */
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ItemRow {
  id: string;
  household_id: string;
  checklist_id: string;
  name: string;
  quantity: number;
  sort_order: number;
  checked_at: string | null;
  checked_by: string | null;
  /** 持ち物のアイコン（design.md 5.7）。なしは null */
  icon: string | null;
  /** 使う曜日（0=日〜6=土、design.md 5.9）。毎日は null */
  weekdays: number[] | null;
  /** 今回だけの持ち物の日付（"YYYY-MM-DD"、design.md 5.10）。今回だけでなければ null */
  only_on: string | null;
  /** 今回だけスキップした時刻・人（design.md 5.13）。スキップしていなければ null */
  skipped_at: string | null;
  skipped_by: string | null;
  created_at: string;
  updated_at: string;
}

/** リストと持ち物（取得の結果・全置き換え・取り込みの引数） */
export interface ChecklistWithItemsRow extends ChecklistRow {
  items: ItemRow[];
}

/** 取得するときの列（items は外部キーで埋め込む） */
export const CHECKLIST_COLUMNS =
  'id, household_id, name, last_reset_at, last_reset_by, sort_order, created_at, updated_at';
export const ITEM_COLUMNS =
  'id, household_id, checklist_id, name, quantity, sort_order, checked_at, checked_by, icon, weekdays, only_on, skipped_at, skipped_by, created_at, updated_at';
export const CHECKLIST_WITH_ITEMS_SELECT = `${CHECKLIST_COLUMNS}, items(${ITEM_COLUMNS})`;
