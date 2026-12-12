// info_sources / info_entries の RPC の形（supabase-js に依存しない。中継サーバーからも読む。design.md 5.17）

/** save_info_source の p_source */
export interface InfoSourcePayload {
  id: string;
  title: string;
  method: string;
  file_name: string | null;
  period_from: string;
  period_to: string;
  created_at: string;
  updated_at: string;
}

/** save_info_source の p_entries の1件（position はサーバーが渡された順に振る） */
export interface InfoEntryPayload {
  id: string;
  date: string | null;
  month: string | null;
  heading: string;
  targets: string[];
  content: string;
  created_at: string;
  updated_at: string;
}

/** 資料（info_sources）の列 */
export const INFO_SOURCE_COLUMNS_WITHOUT_ENTRIES = 'id, title, method, file_name, period_from, period_to, created_by, updated_by, created_at, updated_at';
/** 項目（info_entries）の列 */
export const INFO_ENTRY_COLUMNS = 'id, position, date, month, heading, targets, content, created_at, updated_at';
/** 資料の列（info_entries を埋め込んで1回で読む） */
export const INFO_SOURCE_COLUMNS = `${INFO_SOURCE_COLUMNS_WITHOUT_ENTRIES}, info_entries(${INFO_ENTRY_COLUMNS})`;
