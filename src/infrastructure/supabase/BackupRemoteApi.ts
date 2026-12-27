import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdviceSettingsPayload } from './adviceRows';
import type { InfoEntryPayload, InfoSourcePayload } from './infoRows';
import { request as call } from './request';
import type { ChecklistWithItemsRow } from './rows';
import type { StampRow } from './StampRemoteApi';

/** restore_backup の p_backup（design.md 5.21）。無いキーの部分は変えない */
export interface RestoreBackupPayload {
  checklists: ChecklistWithItemsRow[];
  info_sources?: {
    source: InfoSourcePayload & { created_by: string | null; updated_by: string | null };
    entries: InfoEntryPayload[];
  }[];
  settings?: AdviceSettingsPayload;
  stamps?: StampRow[];
}

/** 復元の通信部分（失敗は RemoteCallError）。実装は SupabaseBackupRemoteApi、テストでは偽物 */
export interface BackupRemoteApi {
  /** rpc('restore_backup')。1トランザクションで、失敗したら何も変わらない */
  restoreBackup(payload: RestoreBackupPayload): Promise<void>;
}

/** supabase-js を呼ぶだけの薄い層（ほかの RemoteApi と同じく単体テストはしない） */
export class SupabaseBackupRemoteApi implements BackupRemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  async restoreBackup(payload: RestoreBackupPayload): Promise<void> {
    await call(() => this.client.rpc('restore_backup', { p_backup: payload }));
  }
}
