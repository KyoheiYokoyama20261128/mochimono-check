import type { SupabaseClient } from '@supabase/supabase-js';
import { rowString, subscribePostgresChanges } from './realtime';
import { request as call } from './request';
import type { RemoteChannelHandlers } from './RemoteChangeNotifier';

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

/** 登録情報の通信部分（失敗は RemoteCallError）。実装は SupabaseInfoRemoteApi、テストでは偽物 */
export interface InfoRemoteApi {
  /** 世帯の資料を項目付きで（info_sources に info_entries を埋め込んで1回で読む） */
  fetchSources(householdId: string): Promise<unknown[]>;
  /** rpc('save_info_source') */
  saveSource(source: InfoSourcePayload, entries: InfoEntryPayload[]): Promise<void>;
  /** rpc('delete_info_source') */
  deleteSource(sourceId: string): Promise<void>;
  /**
   * info_sources の変更の購読。DELETE は RLS で絞られないので、isKnown(id) が true の資料のときだけ通知する
   */
  subscribeSources(householdId: string, handlers: RemoteChannelHandlers, isKnown: (sourceId: string) => boolean): () => void;
}

export const INFO_SOURCE_COLUMNS =
  'id, title, method, file_name, period_from, period_to, created_by, updated_by, created_at, updated_at, ' +
  'info_entries(id, position, date, month, heading, targets, content, created_at, updated_at)';

/** supabase-js を呼ぶだけの薄い層（既存の SupabaseChecklistRemoteApi と同じく単体テストはしない） */
export class SupabaseInfoRemoteApi implements InfoRemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  async fetchSources(householdId: string): Promise<unknown[]> {
    const data = await call(() => this.client.from('info_sources').select(INFO_SOURCE_COLUMNS).eq('household_id', householdId));
    return Array.isArray(data) ? data : [];
  }

  async saveSource(source: InfoSourcePayload, entries: InfoEntryPayload[]): Promise<void> {
    await call(() => this.client.rpc('save_info_source', { p_source: source, p_entries: entries }));
  }

  async deleteSource(sourceId: string): Promise<void> {
    await call(() => this.client.rpc('delete_info_source', { p_id: sourceId }));
  }

  subscribeSources(householdId: string, handlers: RemoteChannelHandlers, isKnown: (sourceId: string) => boolean): () => void {
    const filter = `household_id=eq.${householdId}`;
    const onChange = () => handlers.onChange();
    return subscribePostgresChanges(
      this.client,
      `info:${householdId}`,
      [
        { event: 'INSERT', table: 'info_sources', filter, onChange },
        { event: 'UPDATE', table: 'info_sources', filter, onChange },
        {
          event: 'DELETE',
          table: 'info_sources',
          onChange: (row) => {
            const id = rowString(row, 'id');
            if (id !== null && isKnown(id)) handlers.onChange();
          },
        },
      ],
      handlers.onStatus,
    );
  }
}
