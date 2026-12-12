import type { SupabaseClient } from '@supabase/supabase-js';
import { subscribePostgresChanges } from './realtime';
import { request as call } from './request';
import type { RemoteChannelHandlers } from './RemoteChangeNotifier';

/** household_stamps の行（household_id を除く。design.md 5.15） */
export interface StampRow {
  day: string;
  stamped_at: string;
}

/** スタンプ帳の通信部分（失敗は RemoteCallError）。実装は SupabaseStampRemoteApi、テストでは偽物 */
export interface StampRemoteApi {
  fetchStamps(householdId: string): Promise<unknown[]>;
  /** rpc('add_stamp')。その日の行を返す（あれば何もしない） */
  addStamp(day: string): Promise<unknown>;
  subscribeStamps(householdId: string, handlers: RemoteChannelHandlers): () => void;
}

/** supabase-js を呼ぶだけの薄い層（ほかの RemoteApi と同じく単体テストはしない） */
export class SupabaseStampRemoteApi implements StampRemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  async fetchStamps(householdId: string): Promise<unknown[]> {
    const data = await call(() =>
      this.client.from('household_stamps').select('day, stamped_at').eq('household_id', householdId).order('day'),
    );
    return Array.isArray(data) ? data : [];
  }

  addStamp(day: string): Promise<unknown> {
    return call(() => this.client.rpc('add_stamp', { p_day: day }));
  }

  subscribeStamps(householdId: string, handlers: RemoteChannelHandlers): () => void {
    const filter = `household_id=eq.${householdId}`;
    return subscribePostgresChanges(
      this.client,
      `stamps:${householdId}`,
      [{ event: 'INSERT', table: 'household_stamps', filter, onChange: () => handlers.onChange() }],
      handlers.onStatus,
    );
  }
}
