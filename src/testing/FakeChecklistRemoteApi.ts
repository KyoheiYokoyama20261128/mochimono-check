import type { SaveChecklistPayload } from '../infrastructure/supabase/checklistDiff';
import type { ChecklistRemoteApi, RemoteChangeHandlers } from '../infrastructure/supabase/ChecklistRemoteApi';
import { RemoteCallError } from '../infrastructure/supabase/errors';
import type { ChecklistRow, ChecklistWithItemsRow, ItemRow } from '../infrastructure/supabase/rows';

type Method = 'fetchAll' | 'fetchOne' | 'saveChecklist' | 'deleteChecklist' | 'replaceAll';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * テスト用の ChecklistRemoteApi。メモリ上の行で save_checklist などのサーバーの動き（9.4）をまねる。
 * - offline = true で全メソッドが network の RemoteCallError になる
 * - failNext で次の1回を任意のエラーにする
 * - 呼ばれた payload を savedPayloads に記録する
 * - Realtime の通知は emit* で手で起こす（書き込みでは自動で起こさない）
 * 同じインスタンスを2つのリポジトリに渡すと「夫婦の2台が同じサーバーを使う」状態になる。
 */
export class FakeChecklistRemoteApi implements ChecklistRemoteApi {
  readonly checklists = new Map<string, ChecklistRow>();
  readonly items = new Map<string, ItemRow>();
  readonly savedPayloads: SaveChecklistPayload[] = [];
  readonly calls: Record<Method, number> = {
    fetchAll: 0,
    fetchOne: 0,
    saveChecklist: 0,
    deleteChecklist: 0,
    replaceAll: 0,
  };
  /** true にすると全メソッドが通信エラーになる */
  offline = false;
  /** 他の世帯が使っている ID（replaceAll で重なると 23505） */
  readonly foreignIds = new Set<string>();

  private readonly subscriptions = new Map<number, { householdId: string; handlers: RemoteChangeHandlers }>();
  private nextSubscriptionId = 1;
  private readonly failures = new Map<Method, unknown>();

  /** 開いているチャンネルの数 */
  get subscriptionCount(): number {
    return this.subscriptions.size;
  }

  failNext(method: Method, error: unknown): void {
    this.failures.set(method, error);
  }

  /** サーバーに直接行を入れる（相手の端末が保存した状態など） */
  seed(row: ChecklistWithItemsRow): void {
    const { items, ...checklist } = clone(row);
    this.checklists.set(checklist.id, checklist);
    for (const item of items) this.items.set(item.id, item);
  }

  /** 世帯の末尾に足すときの並び順（最大 + 1000。リストが無ければ 1000）。サーバーの save_checklist・import_checklists と同じ（5.11） */
  nextSortOrder(householdId: string): number {
    const orders = [...this.checklists.values()]
      .filter((c) => c.household_id === householdId)
      .map((c) => c.sort_order ?? 0);
    return (orders.length === 0 ? 0 : Math.max(...orders)) + 1000;
  }

  /** サーバーで直接リストを消す（相手の端末が削除した） */
  remove(id: string): void {
    this.checklists.delete(id);
    for (const [itemId, item] of this.items) if (item.checklist_id === id) this.items.delete(itemId);
  }

  // ---- Realtime の通知をまねる ----
  emitChecklistChanged(id: string): void {
    this.each((h) => h.onChecklistChanged(id));
  }
  emitChecklistDeleted(id: string): void {
    this.each((h) => h.onChecklistDeleted(id));
  }
  emitItemChanged(checklistId: string): void {
    this.each((h) => h.onItemChanged(checklistId));
  }
  emitStatus(status: 'subscribed' | 'disconnected'): void {
    this.each((h) => h.onStatus(status));
  }

  // ---- ChecklistRemoteApi ----

  async fetchAll(householdId: string): Promise<unknown[]> {
    this.begin('fetchAll');
    return [...this.checklists.values()]
      .filter((c) => c.household_id === householdId)
      .sort(
        (a, b) =>
          (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
          a.created_at.localeCompare(b.created_at) ||
          a.id.localeCompare(b.id),
      )
      .map((c) => this.withItems(c));
  }

  async fetchOne(id: string): Promise<unknown | null> {
    this.begin('fetchOne');
    const c = this.checklists.get(id);
    return c === undefined ? null : this.withItems(c);
  }

  async saveChecklist(payload: SaveChecklistPayload): Promise<void> {
    this.begin('saveChecklist');
    this.savedPayloads.push(clone(payload));
    const id = payload.checklist.id;
    const exists = this.checklists.has(id);
    if ((payload.mode === 'update' || payload.mode === 'items_only') && !exists) {
      throw new RemoteCallError('server', 'P0001', 'checklist_not_found', 400);
    }
    if (payload.mode !== 'items_only') {
      // 古いアプリの送るリストには sort_order キーが無いことがある（テストでは キーを消して送る）。
      // 本物と同じく、新しいリストは世帯の末尾、既存のリストは保存済みの並び順を残す（5.11）
      const sent: Partial<ChecklistRow> = payload.checklist;
      const sortOrder =
        typeof sent.sort_order === 'number'
          ? sent.sort_order
          : (this.checklists.get(id)?.sort_order ?? this.nextSortOrder(payload.checklist.household_id));
      this.checklists.set(id, { ...clone(payload.checklist), sort_order: sortOrder });
    }
    for (const itemId of payload.deleteItemIds) {
      if (this.items.get(itemId)?.checklist_id === id) this.items.delete(itemId);
    }
    const householdId = this.checklists.get(id)!.household_id;
    for (const item of payload.upsertItems) {
      const current = this.items.get(item.id);
      if (current !== undefined && current.checklist_id !== id) continue;
      // 古いアプリの送る持ち物には新しいキーが無いことがある（テストでは キーを消して送る）
      const sent: Partial<ItemRow> = item;
      // 本物と同じく、icon キーの無い持ち物（古いアプリ）は保存済みのアイコンを残す（5.7）
      const icon = 'icon' in sent ? (sent.icon ?? null) : (current?.icon ?? null);
      // weekdays も同じ（5.9）
      const weekdays = 'weekdays' in sent ? (sent.weekdays ?? null) : (current?.weekdays ?? null);
      // only_on も同じ（5.10）。ただし only_on キーが無く曜日を付けたとき（古いアプリ）は日付を消す
      const onlyOn =
        'only_on' in sent
          ? (sent.only_on ?? null)
          : 'weekdays' in sent && sent.weekdays !== null
            ? null
            : (current?.only_on ?? null);
      // skipped_at も同じ（5.13）。skipped_by は時刻が変わったときだけ送られた値（本物は本人のときだけ）
      const skippedAt = 'skipped_at' in sent ? (sent.skipped_at ?? null) : (current?.skipped_at ?? null);
      const skippedBy =
        'skipped_at' in sent && skippedAt !== (current?.skipped_at ?? null)
          ? (sent.skipped_by ?? null)
          : skippedAt === null
            ? null
            : (current?.skipped_by ?? null);
      this.items.set(item.id, {
        ...clone(item),
        icon,
        weekdays,
        only_on: onlyOn,
        skipped_at: skippedAt,
        skipped_by: skippedBy,
        checklist_id: id,
        household_id: householdId,
      });
    }
  }

  async deleteChecklist(id: string): Promise<void> {
    this.begin('deleteChecklist');
    this.remove(id);
  }

  async replaceAll(rows: ChecklistWithItemsRow[]): Promise<void> {
    this.begin('replaceAll');
    if (rows.some((r) => this.foreignIds.has(r.id) || r.items.some((i) => this.foreignIds.has(i.id)))) {
      throw new RemoteCallError('server', '23505', 'duplicate key value violates unique constraint', 409);
    }
    const householdIds = new Set(rows.map((r) => r.household_id));
    for (const c of [...this.checklists.values()]) if (householdIds.has(c.household_id)) this.remove(c.id);
    for (const row of rows) this.seed(row);
  }

  subscribe(householdId: string, handlers: RemoteChangeHandlers): () => void {
    const id = this.nextSubscriptionId++;
    this.subscriptions.set(id, { householdId, handlers });
    return () => {
      this.subscriptions.delete(id);
    };
  }

  private withItems(c: ChecklistRow): ChecklistWithItemsRow {
    const items = [...this.items.values()].filter((i) => i.checklist_id === c.id);
    return clone({ ...c, items });
  }

  private each(fn: (handlers: RemoteChangeHandlers) => void): void {
    for (const { handlers } of [...this.subscriptions.values()]) fn(handlers);
  }

  private begin(method: Method): void {
    this.calls[method] += 1;
    if (this.failures.has(method)) {
      const error = this.failures.get(method);
      this.failures.delete(method);
      throw error;
    }
    if (this.offline) throw new RemoteCallError('network', null, 'TypeError: Load failed', 0);
  }
}
