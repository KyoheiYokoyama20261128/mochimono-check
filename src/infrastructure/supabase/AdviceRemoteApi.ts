import type { SupabaseClient } from '@supabase/supabase-js';
import { subscribePostgresChanges } from './realtime';
import { request as call } from './request';
import type { RemoteChannelHandlers } from './RemoteChangeNotifier';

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
}

/** アドバイスと設定の通信部分（失敗は RemoteCallError）。実装は SupabaseAdviceRemoteApi、テストでは偽物 */
export interface AdviceRemoteApi {
  fetchAdvice(householdId: string, checklistId: string, date: string): Promise<unknown | null>;
  fetchAdvicesByDate(householdId: string, date: string): Promise<unknown[]>;
  /** rpc('save_daily_advice')。保存済み（先に保存された方）の行を返す */
  saveDailyAdvice(payload: DailyAdvicePayload): Promise<unknown>;
  /** rpc('regenerate_daily_advice')。置き換えた行を返す。上限なら P0001 regeneration_limit */
  regenerateDailyAdvice(payload: DailyAdvicePayload): Promise<unknown>;
  fetchSettings(householdId: string): Promise<unknown | null>;
  /** rpc('save_advice_settings')。保存した行を返す */
  saveSettings(payload: AdviceSettingsPayload): Promise<unknown>;
  subscribeAdvices(householdId: string, handlers: RemoteChannelHandlers): () => void;
  subscribeSettings(householdId: string, handlers: RemoteChannelHandlers): () => void;
}

const ADVICE_COLUMNS = 'checklist_id, date, sections, source, fallback_reason, basis, regeneration_count, generated_at';
/**
 * 設定の列。keyword_exclusions / source_exclusions（20261203001000）は列名を書かずに '*' で読む。
 * マイグレーションを当てる前の Supabase でも読み込みが失敗しないように（無ければ Mapper が空として扱う）
 */
const SETTINGS_COLUMNS = '*';

/** supabase-js を呼ぶだけの薄い層（既存の SupabaseChecklistRemoteApi と同じく単体テストはしない） */
export class SupabaseAdviceRemoteApi implements AdviceRemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  fetchAdvice(householdId: string, checklistId: string, date: string): Promise<unknown | null> {
    return call(() =>
      this.client
        .from('daily_advices')
        .select(ADVICE_COLUMNS)
        .eq('household_id', householdId)
        .eq('checklist_id', checklistId)
        .eq('date', date)
        .maybeSingle(),
    );
  }

  async fetchAdvicesByDate(householdId: string, date: string): Promise<unknown[]> {
    const data = await call(() =>
      this.client.from('daily_advices').select(ADVICE_COLUMNS).eq('household_id', householdId).eq('date', date),
    );
    return Array.isArray(data) ? data : [];
  }

  saveDailyAdvice(payload: DailyAdvicePayload): Promise<unknown> {
    return call(() => this.client.rpc('save_daily_advice', { p_advice: payload }));
  }

  regenerateDailyAdvice(payload: DailyAdvicePayload): Promise<unknown> {
    return call(() => this.client.rpc('regenerate_daily_advice', { p_advice: payload }));
  }

  fetchSettings(householdId: string): Promise<unknown | null> {
    return call(() =>
      this.client.from('household_advice_settings').select(SETTINGS_COLUMNS).eq('household_id', householdId).maybeSingle(),
    );
  }

  saveSettings(payload: AdviceSettingsPayload): Promise<unknown> {
    return call(() => this.client.rpc('save_advice_settings', { p_settings: payload }));
  }

  subscribeAdvices(householdId: string, handlers: RemoteChannelHandlers): () => void {
    const filter = `household_id=eq.${householdId}`;
    const onChange = () => handlers.onChange();
    return subscribePostgresChanges(
      this.client,
      `advice:${householdId}`,
      [
        { event: 'INSERT', table: 'daily_advices', filter, onChange },
        { event: 'UPDATE', table: 'daily_advices', filter, onChange },
      ],
      handlers.onStatus,
    );
  }

  subscribeSettings(householdId: string, handlers: RemoteChannelHandlers): () => void {
    const filter = `household_id=eq.${householdId}`;
    const onChange = () => handlers.onChange();
    return subscribePostgresChanges(
      this.client,
      `advice-settings:${householdId}`,
      [
        { event: 'INSERT', table: 'household_advice_settings', filter, onChange },
        { event: 'UPDATE', table: 'household_advice_settings', filter, onChange },
      ],
      handlers.onStatus,
    );
  }
}
