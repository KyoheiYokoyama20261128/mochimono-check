import type { SupabaseClient } from '@supabase/supabase-js';
import { rowString, subscribePostgresChanges } from './realtime';
import { request as call } from './request';
import type { RemoteChannelHandlers } from './RemoteChangeNotifier';
import { INFO_SOURCE_COLUMNS, type InfoEntryPayload, type InfoSourcePayload } from './infoRows';

export { INFO_SOURCE_COLUMNS } from './infoRows';
export type { InfoEntryPayload, InfoSourcePayload } from './infoRows';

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
