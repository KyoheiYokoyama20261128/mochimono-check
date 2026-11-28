import type { SaveChecklistPayload } from './checklistDiff';
import type { ChecklistWithItemsRow } from './rows';

/** Realtime の通知（design.md 9.5）。行の値は使わず「どのリストが変わったか」だけを伝える */
export interface RemoteChangeHandlers {
  onChecklistChanged(id: string): void;
  /** DELETE はフィルタできないので、他の世帯のリストの ID も届きうる */
  onChecklistDeleted(id: string): void;
  onItemChanged(checklistId: string): void;
  onStatus(status: 'subscribed' | 'disconnected'): void;
}

/**
 * SupabaseChecklistRepository が使う通信部分（design.md 9.9）。
 * 失敗は RemoteCallError（errors.ts）で投げる。実装は SupabaseChecklistRemoteApi、テストでは FakeChecklistRemoteApi。
 */
export interface ChecklistRemoteApi {
  /** 世帯の全リスト（items を埋め込んだ行・未検証）。作成日時順 */
  fetchAll(householdId: string): Promise<unknown[]>;
  /** 1件。無ければ（見えなければ）null */
  fetchOne(id: string): Promise<unknown | null>;
  /** rpc('save_checklist', { p_mode, p_checklist, p_upsert_items, p_delete_item_ids }) */
  saveChecklist(payload: SaveChecklistPayload): Promise<void>;
  /** from('checklists').delete().eq('id', id)。持ち物は on delete cascade */
  deleteChecklist(id: string): Promise<void>;
  /** rpc('replace_all_checklists', { p_checklists }) */
  replaceAll(rows: ChecklistWithItemsRow[]): Promise<void>;
  /** チャンネル household:<householdId> を購読する。戻り値で解除 */
  subscribe(householdId: string, handlers: RemoteChangeHandlers): () => void;
}
