import { OfflineError } from '../../application/errors';
import type { Checklist, ChecklistId } from '../../domain/checklist/Checklist';
import type {
  ChecklistChangeEvent,
  ChecklistRepository,
  SkippedDataReport,
} from '../../domain/checklist/ChecklistRepository';
import { compareChecklists } from '../../domain/checklist/checklistOrder';
import { ChecklistNotFoundError } from '../../domain/checklist/errors';
import type { HouseholdId } from '../../domain/household/Member';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { diffChecklist } from './checklistDiff';
import type { ChecklistRemoteApi } from './ChecklistRemoteApi';
import { toAppError, toRemoteCallError, toReplaceAllError } from './errors';
import { SupabaseRowMapper } from './SupabaseRowMapper';

export interface SupabaseChecklistRepositoryOptions {
  /** BrowserLifecycle。前面復帰・オンライン復帰で全部取り直す */
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  /** Realtime の通知をためる時間。既定 100ms */
  coalesceMs?: number;
  /** 最後のリスナーが外れてからチャンネルを閉じるまでの時間（画面の切り替えで開き直さないように）。既定 5000ms */
  closeDelayMs?: number;
}

/** ためた通知のうち異なるリストがこの数以上なら replacedAll 1つにまとめる */
export const COALESCE_REPLACED_ALL_THRESHOLD = 4;

/**
 * 第2段階のリポジトリ（design.md 9.9）。世帯のリストを Supabase に保存する。
 * - キャッシュ（最後に読んだ・書いた内容）を差分保存の基準・オフライン時の表示・DELETE 通知の絞り込みに使う
 * - 画面を速く変えるため（Q16）: 保存は先にキャッシュを変えて saved を通知し、完了を待たない（失敗したら戻して通知し直す）。
 *   Realtime がつながっていて、読んでから相手の変更の通知が来ていないリスト（fresh）は、findById で取り直さずキャッシュを返す
 * - 保存は差分だけを RPC save_checklist で1トランザクションに
 * - Realtime の通知は「どのリストが変わったか」だけを伝え、100ms ためてまとめる（9.5）
 * - 通信できないとき: 読み込みはキャッシュを返す（無ければ OfflineError('read')）、書き込みは OfflineError('write')
 */
export class SupabaseChecklistRepository implements ChecklistRepository {
  private readonly cache = new Map<ChecklistId, Checklist>();
  /** 一覧を一度でも読めたか（オフラインの findAll でキャッシュを返してよいか） */
  private listLoaded = false;
  private readonly listeners = new Set<(event: ChecklistChangeEvent) => void>();
  private readonly logger: Pick<Console, 'warn'>;
  private readonly coalesceMs: number;
  private readonly closeDelayMs: number;
  private readonly lifecycle: ResumeEventSource | undefined;

  private unsubscribeRemote: (() => void) | null = null;
  private unsubscribeLifecycle: (() => void) | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  /** チャンネルが切れたことがあるか（つながり直したら全部取り直す） */
  private disconnected = false;
  /** Realtime がつながっているか（つながっている間だけ fresh を信じる） */
  private live = false;
  /** 読んでから（保存してから）相手の変更の通知が来ていないリスト。findById で取り直さずキャッシュを返してよい */
  private readonly fresh = new Set<ChecklistId>();
  /** 保存中のリスト（件数）。保存中の findById は保存する内容を返す */
  private readonly saving = new Map<ChecklistId, number>();
  /** 保存中に変更の通知を出したリスト（保存中はキャッシュを返したので、保存が終わったら読み直してもらう） */
  private readonly notifiedWhileSaving = new Set<ChecklistId>();

  /** Realtime 由来でためている通知（同じ ID は最後の1つ） */
  private readonly pending = new Map<ChecklistId, ChecklistChangeEvent>();
  private pendingReplacedAll = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly api: ChecklistRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseChecklistRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.coalesceMs = options.coalesceMs ?? 100;
    this.closeDelayMs = options.closeDelayMs ?? 5000;
    this.lifecycle = options.lifecycle;
  }

  async findAll(): Promise<Checklist[]> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchAll(this.householdId);
    } catch (e) {
      if (this.isNetwork(e) && this.listLoaded) return this.cachedList();
      throw toAppError(e, 'read');
    }
    const lists: Checklist[] = [];
    rows.forEach((row, i) => {
      const c = this.parse(row, `checklists[${i}]`);
      if (c !== null) lists.push(c);
    });
    // 保存中のリストは、保存する内容のまま（取り直した古い内容で画面を戻さない）
    const next = new Map<ChecklistId, Checklist>();
    for (const c of lists) next.set(c.id, this.saving.has(c.id) ? (this.cache.get(c.id) ?? c) : c);
    for (const id of this.saving.keys()) {
      const c = this.cache.get(id);
      if (c !== undefined) next.set(id, c);
    }
    this.cache.clear();
    for (const [id, c] of next) this.cache.set(id, c);
    for (const c of lists) this.markFresh(c.id);
    this.listLoaded = true;
    return [...next.values()].sort(compareChecklists);
  }

  async findById(id: ChecklistId): Promise<Checklist | null> {
    const cached = this.cache.get(id);
    if (cached !== undefined && (this.saving.has(id) || (this.live && this.fresh.has(id)))) return cached;
    let row: unknown;
    try {
      row = await this.api.fetchOne(id);
    } catch (e) {
      if (this.isNetwork(e)) {
        const cached = this.cache.get(id);
        if (cached !== undefined) return cached;
      }
      throw toAppError(e, 'read');
    }
    // 取り直している間に保存が始まったら、保存する内容を優先する
    if (this.saving.has(id)) return this.cache.get(id) ?? null;
    const c = row === null ? null : this.parse(row, 'checklist');
    if (c === null) this.cache.delete(id);
    else {
      this.cache.set(id, c);
      this.markFresh(id);
    }
    return c;
  }

  async save(checklist: Checklist): Promise<void> {
    const id = checklist.id;
    const base = this.cache.get(id) ?? null;
    const payload = diffChecklist(base, checklist, this.householdId);
    if (payload === null) return;
    // 先に画面を変える（保存の完了を待たない。Q16）
    this.cache.set(id, checklist);
    this.saving.set(id, (this.saving.get(id) ?? 0) + 1);
    this.emit({ type: 'saved', id });
    try {
      await this.api.saveChecklist(payload);
    } catch (e) {
      const error = toAppError(e, 'write', { checklistId: id });
      this.endSaving(id);
      if (error instanceof ChecklistNotFoundError) {
        // 相手が削除していた。復活させず、一覧へ戻れるよう deleted を通知する
        this.cache.delete(id);
        this.fresh.delete(id);
        this.emit({ type: 'deleted', id });
      } else {
        // 元に戻して、画面も戻す
        if (this.cache.get(id) === checklist) {
          if (base === null) this.cache.delete(id);
          else this.cache.set(id, base);
        }
        this.notifiedWhileSaving.delete(id);
        this.emit({ type: 'saved', id });
      }
      throw error;
    }
    this.endSaving(id);
    // 保存中に相手の変更の通知が来ていたら、いまの内容を読み直してもらう
    if (this.notifiedWhileSaving.delete(id)) this.emit({ type: 'saved', id });
  }

  async delete(id: ChecklistId): Promise<void> {
    try {
      await this.api.deleteChecklist(id);
    } catch (e) {
      throw toAppError(e, 'write');
    }
    this.cache.delete(id);
    this.fresh.delete(id);
    this.emit({ type: 'deleted', id });
  }

  async replaceAll(checklists: Checklist[]): Promise<void> {
    const rows = checklists.map((c) => SupabaseRowMapper.toChecklistWithItemsRow(c, this.householdId));
    try {
      await this.api.replaceAll(rows);
    } catch (e) {
      throw toReplaceAllError(e);
    }
    this.adoptRestored(checklists);
  }

  /** バックアップの復元（SupabaseBackupStore）でサーバーのリストが全部置き換わった。手元の内容を入れ替えて通知する */
  adoptRestored(checklists: readonly Checklist[]): void {
    this.cache.clear();
    this.fresh.clear();
    for (const c of checklists) this.cache.set(c.id, c);
    this.listLoaded = true;
    this.emit({ type: 'replacedAll' });
  }

  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (this.listeners.size === 0) this.open();
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size > 0) return;
      if (this.closeDelayMs <= 0) this.close();
      else this.closeTimer = setTimeout(() => this.close(), this.closeDelayMs);
    };
  }

  async takeSkippedDataReport(): Promise<SkippedDataReport | null> {
    return null;
  }

  // ---- private ----

  private open(): void {
    if (this.unsubscribeRemote !== null) return;
    this.disconnected = false;
    this.unsubscribeRemote = this.api.subscribe(this.householdId, {
      onChecklistChanged: (id) => this.queue({ type: 'saved', id }),
      onChecklistDeleted: (id) => {
        // DELETE はフィルタできず他の世帯の ID も届くので、知っているリストだけ
        if (this.cache.has(id)) this.queue({ type: 'deleted', id });
      },
      onItemChanged: (checklistId) => this.queue({ type: 'saved', id: checklistId }),
      onStatus: (status) => {
        if (status === 'disconnected') {
          this.disconnected = true;
          this.live = false;
          this.fresh.clear();
        } else if (this.disconnected) {
          this.live = true;
          // 切れている間の通知は失われているので、全部取り直す
          this.disconnected = false;
          this.queue({ type: 'replacedAll' });
        } else {
          // つながる前に読んだ内容は、つながるまでの間の変更を見ていないかもしれないので信じない
          this.fresh.clear();
          this.live = true;
        }
      },
    });
    this.unsubscribeLifecycle =
      this.lifecycle?.onResume(() => {
        // 裏にいた間は通知を受け取れていないかもしれない
        this.fresh.clear();
        this.queue({ type: 'replacedAll' });
      }) ?? null;
  }

  private close(): void {
    this.closeTimer = null;
    this.unsubscribeRemote?.();
    this.unsubscribeRemote = null;
    this.live = false;
    this.fresh.clear();
    this.unsubscribeLifecycle?.();
    this.unsubscribeLifecycle = null;
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pending.clear();
    this.pendingReplacedAll = false;
  }

  private queue(event: ChecklistChangeEvent): void {
    // 相手（または自分の保存の反映）の変更の通知。次の findById では取り直す
    if (event.type === 'replacedAll') {
      this.pendingReplacedAll = true;
      this.fresh.clear();
    } else {
      this.pending.set(event.id, event);
      this.fresh.delete(event.id);
    }
    this.flushTimer ??= setTimeout(() => this.flush(), this.coalesceMs);
  }

  private flush(): void {
    this.flushTimer = null;
    const events = [...this.pending.values()];
    const all = this.pendingReplacedAll || events.length >= COALESCE_REPLACED_ALL_THRESHOLD;
    this.pending.clear();
    this.pendingReplacedAll = false;
    // 保存中のリストはキャッシュ（保存する内容）を返すので、保存が終わったら読み直してもらう
    for (const id of this.saving.keys()) {
      if (all || events.some((e) => e.type !== 'replacedAll' && e.id === id)) this.notifiedWhileSaving.add(id);
    }
    if (all) this.emit({ type: 'replacedAll' });
    else for (const event of events) this.emit(event);
  }

  private markFresh(id: ChecklistId): void {
    if (this.live) this.fresh.add(id);
  }

  private endSaving(id: ChecklistId): void {
    const n = (this.saving.get(id) ?? 1) - 1;
    if (n <= 0) this.saving.delete(id);
    else this.saving.set(id, n);
  }

  private emit(event: ChecklistChangeEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  private cachedList(): Checklist[] {
    return [...this.cache.values()].sort(compareChecklists);
  }

  private isNetwork(e: unknown): boolean {
    return e instanceof OfflineError || toRemoteCallError(e).kind === 'network';
  }

  /** 読めない行は読み飛ばして警告する（サーバーのデータは消さない） */
  private parse(row: unknown, path: string): Checklist | null {
    try {
      return SupabaseRowMapper.fromRow(row, path);
    } catch (e) {
      this.logger.warn('[mochimono-check] 読めないリストを読み飛ばしました', e);
      return null;
    }
  }
}
