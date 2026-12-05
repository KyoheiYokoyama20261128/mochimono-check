import type { SupabaseClient } from '@supabase/supabase-js';
import type { SaveChecklistPayload } from './checklistDiff';
import type { ChecklistRemoteApi, RemoteChangeHandlers } from './ChecklistRemoteApi';
import { rowString, subscribePostgresChanges } from './realtime';
import { request as call } from './request';
import { CHECKLIST_WITH_ITEMS_SELECT, type ChecklistWithItemsRow } from './rows';

/**
 * supabase-js を呼ぶだけの薄い層（design.md 9.9）。単体テストはせず、結合テストと実機で確かめる。
 * 読み込み・リストの削除は Data API を RLS の下で直接、書き込みは RPC（9.4）。
 */
export class SupabaseChecklistRemoteApi implements ChecklistRemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  async fetchAll(householdId: string): Promise<unknown[]> {
    const data = await call(() =>
      this.client
        .from('checklists')
        .select(CHECKLIST_WITH_ITEMS_SELECT)
        .eq('household_id', householdId)
        .order('sort_order')
        .order('created_at')
        .order('id'),
    );
    return Array.isArray(data) ? data : [];
  }

  async fetchOne(id: string): Promise<unknown | null> {
    return call(() => this.client.from('checklists').select(CHECKLIST_WITH_ITEMS_SELECT).eq('id', id).maybeSingle());
  }

  async saveChecklist(payload: SaveChecklistPayload): Promise<void> {
    await call(() =>
      this.client.rpc('save_checklist', {
        p_mode: payload.mode,
        p_checklist: payload.checklist,
        p_upsert_items: payload.upsertItems,
        p_delete_item_ids: payload.deleteItemIds,
      }),
    );
  }

  async deleteChecklist(id: string): Promise<void> {
    await call(() => this.client.from('checklists').delete().eq('id', id));
  }

  async replaceAll(rows: ChecklistWithItemsRow[]): Promise<void> {
    await call(() => this.client.rpc('replace_all_checklists', { p_checklists: rows }));
  }

  subscribe(householdId: string, handlers: RemoteChangeHandlers): () => void {
    const filter = `household_id=eq.${householdId}`;
    const onChecklist = (row: Record<string, unknown>) => {
      const id = rowString(row, 'id');
      if (id !== null) handlers.onChecklistChanged(id);
    };
    const onItem = (row: Record<string, unknown>) => {
      const checklistId = rowString(row, 'checklist_id');
      if (checklistId !== null) handlers.onItemChanged(checklistId);
    };
    return subscribePostgresChanges(
      this.client,
      `household:${householdId}`,
      [
        { event: 'INSERT', table: 'checklists', filter, onChange: onChecklist },
        { event: 'UPDATE', table: 'checklists', filter, onChange: onChecklist },
        {
          // DELETE はフィルタできない（主キーだけが届く）。キャッシュにある ID かはリポジトリが確かめる
          event: 'DELETE',
          table: 'checklists',
          onChange: (row) => {
            const id = rowString(row, 'id');
            if (id !== null) handlers.onChecklistDeleted(id);
          },
        },
        { event: 'INSERT', table: 'items', filter, onChange: onItem },
        { event: 'UPDATE', table: 'items', filter, onChange: onItem },
        // items の DELETE は購読しない（removeItem はリストの updatedAt も進めるので checklists の UPDATE で届く）
      ],
      handlers.onStatus,
    );
  }
}
