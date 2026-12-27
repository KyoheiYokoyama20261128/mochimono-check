// daily_advices / household_advice_settings の行の形（supabase-js に依存しない。中継サーバーからも読む。design.md 5.17）

/** daily_advices の行（household_id を除く） */
export interface DailyAdviceRow {
  checklist_id: string;
  date: string;
  sections: unknown;
  source: string;
  fallback_reason: string | null;
  basis: unknown;
  regeneration_count: number;
  generated_at: string;
}

/** save_daily_advice / regenerate_daily_advice に渡す形 */
export type DailyAdvicePayload = Omit<DailyAdviceRow, 'regeneration_count'>;

/** save_advice_settings に渡す形 */
export interface AdviceSettingsPayload {
  audience_keywords: string[];
  advice_target: string;
  advice_checklist_ids: string[];
  no_day_off_checklist_ids: string[];
  keyword_exclusions: { word: string; checklist_ids: string[] }[];
  source_exclusions: { source_id: string; checklist_ids: string[] }[];
  use_ai: boolean;
  show_parade: boolean;
  show_sky: boolean;
  year_end_day_off: boolean;
  /** 「この先1週間の情報」に出す資料（20261211001800。Q-A41） */
  upcoming_source_ids: string[];
  /** 誕生日（20261213001900。Q-A46） */
  birthdays: { name: string; month: number; day: number }[];
  /** 子どもモードを使うか（20261214002100。design.md 5.14・Q25） */
  kids_mode: boolean;
  /** 通知の設定（20261216002300。design.md 5.17・Q28） */
  notify_checklist_ids: string[];
  notify_not_ready: boolean;
  notify_not_ready_at: string;
  notify_upcoming: boolean;
  notify_partner_ready: boolean;
  /** 通知する日（20261218002500。design.md 5.17・Q29）。リスト ID → 曜日（0=日〜6=土）と祝日 */
  notify_days: Record<string, { weekdays: number[]; holidays: boolean }>;
  /** お休みの期間（リスト ID → 期間。design.md 5.17・Q34） */
  notify_breaks: Record<string, { from: string; to: string }[]>;
  /** 時間割を使うリスト・使わない持ち物をたたむリスト（20261227002600。design.md 5.18） */
  timetable_checklist_ids: string[];
  fold_unused_checklist_ids: string[];
}
