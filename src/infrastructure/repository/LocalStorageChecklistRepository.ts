import type { Checklist, ChecklistId } from '../../domain/checklist/Checklist';
import {
  NewerDataVersionError,
  type ChecklistChangeEvent,
  type ChecklistRepository,
  type SkippedDataReport,
} from '../../domain/checklist/ChecklistRepository';
import type { Clock } from '../../domain/shared/Clock';
import { ChecklistMapper } from '../serialization/ChecklistMapper';
import { NewerSchemaVersionError } from '../serialization/errors';
import { SystemClock } from '../SystemClock';

/** 全リストを1つの JSON として保存するキー（design.md 5.2） */
export const STORAGE_KEY = 'mochimono-check:v1';
/** 壊れた生データの退避先キーの接頭辞。後ろに ISO 8601 のタイムスタンプが付く */
export const CORRUPTED_KEY_PREFIX = 'mochimono-check:corrupted:';

/** localStorage のうち使う部分（テストでは偽物を渡す） */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** storage イベントの発生源（通常は window）。別タブでの変更を検知する */
export interface StorageEventSource {
  addEventListener(type: 'storage', listener: (event: StorageEventLike) => void): void;
  removeEventListener(type: 'storage', listener: (event: StorageEventLike) => void): void;
}
export interface StorageEventLike {
  readonly key: string | null;
  readonly storageArea?: unknown;
}

export interface LocalStorageRepositoryOptions {
  /** 別タブの変更を通知するために storage イベントを購読する対象（window）。省略時は購読しない */
  eventSource?: StorageEventSource;
  /** 退避キーのタイムスタンプ用 */
  clock?: Clock;
  logger?: Pick<Console, 'warn'>;
}

function byCreatedAt(a: Checklist, b: Checklist): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * 第1段階のリポジトリ。キー `mochimono-check:v1` に全リストを1つの JSON で保存する（書き込みが原子的）。
 * 読み込み時に移行を適用し、壊れたリストは読み飛ばして console.warn。壊れた生データは
 * `mochimono-check:corrupted:<timestamp>` に退避し、本体は読めたリストだけで書き直す（警告の繰り返しを防ぐ）。
 * 読み飛ばしたことは takeSkippedDataReport() で1回だけ報告する。
 * schemaVersion がアプリより新しいときは壊れたデータとは扱わず、何も書き換えずに
 * すべての操作を NewerDataVersionError にする（design.md 5.2）。
 */
export class LocalStorageChecklistRepository implements ChecklistRepository {
  private readonly listeners = new Set<(event: ChecklistChangeEvent) => void>();
  private readonly clock: Clock;
  private readonly logger: Pick<Console, 'warn'>;
  private readonly eventSource: StorageEventSource | undefined;
  /** まだ UI に渡していない読み飛ばしの報告 */
  private pendingReport: SkippedDataReport | null = null;
  /** 報告は1回の起動（インスタンス）につき1回まで（退避できず毎回読み飛ばす場合に繰り返さない） */
  private reported = false;

  constructor(
    private readonly storage: StorageLike,
    options: LocalStorageRepositoryOptions = {},
  ) {
    this.clock = options.clock ?? new SystemClock();
    this.logger = options.logger ?? console;
    this.eventSource = options.eventSource;
  }

  async findAll(): Promise<Checklist[]> {
    return this.load();
  }

  async findById(id: ChecklistId): Promise<Checklist | null> {
    return this.load().find((c) => c.id === id) ?? null;
  }

  async save(checklist: Checklist): Promise<void> {
    const lists = this.load();
    const index = lists.findIndex((c) => c.id === checklist.id);
    if (index >= 0) lists[index] = checklist;
    else lists.push(checklist);
    this.write(lists);
    this.emit({ type: 'saved', id: checklist.id });
  }

  async delete(id: ChecklistId): Promise<void> {
    const lists = this.load();
    const remaining = lists.filter((c) => c.id !== id);
    if (remaining.length === lists.length) return;
    this.write(remaining);
    this.emit({ type: 'deleted', id });
  }

  async replaceAll(checklists: Checklist[]): Promise<void> {
    // 新しい形式のデータを上書きしないよう、先に読んで確かめる（NewerDataVersionError なら書かない）
    this.load();
    // 1キーへの1回の書き込みなので、失敗（容量超過など）しても元のデータが残る
    this.write(checklists);
    this.emit({ type: 'replacedAll' });
  }

  async takeSkippedDataReport(): Promise<SkippedDataReport | null> {
    const report = this.pendingReport;
    this.pendingReport = null;
    return report;
  }

  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void {
    if (this.listeners.size === 0) this.eventSource?.addEventListener('storage', this.onStorage);
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) this.eventSource?.removeEventListener('storage', this.onStorage);
    };
  }

  // 別タブでの変更。どのリストが変わったかは分からないので replacedAll として通知する
  private readonly onStorage = (event: StorageEventLike): void => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    if (event.storageArea !== undefined && event.storageArea !== null && event.storageArea !== this.storage) return;
    this.emit({ type: 'replacedAll' });
  };

  private emit(event: ChecklistChangeEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  private write(checklists: readonly Checklist[]): void {
    this.storage.setItem(STORAGE_KEY, JSON.stringify(ChecklistMapper.toStorageRoot(checklists)));
  }

  private load(): Checklist[] {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw === null) return [];

    let entries: unknown[];
    try {
      entries = ChecklistMapper.rawChecklistsFromRoot(JSON.parse(raw));
    } catch (e) {
      // 新しいアプリで保存されたデータ。壊れてはいないので退避も書き直しもしない
      if (e instanceof NewerSchemaVersionError) throw new NewerDataVersionError(e.schemaVersion, { cause: e });
      this.handleCorruption(raw, [], [e]);
      return [];
    }

    const lists: Checklist[] = [];
    const errors: unknown[] = [];
    const seen = new Set<ChecklistId>();
    entries.forEach((entry, i) => {
      try {
        const checklist = ChecklistMapper.fromDto(entry, `checklists[${i}]`);
        if (seen.has(checklist.id)) throw new Error(`checklists[${i}] の ID が重複しています（${checklist.id}）`);
        seen.add(checklist.id);
        lists.push(checklist);
      } catch (e) {
        errors.push(e);
      }
    });
    if (errors.length > 0) this.handleCorruption(raw, lists, errors);
    return lists.sort(byCreatedAt);
  }

  /** 生データを退避し、退避できたら本体を読めたリストだけで書き直す */
  private handleCorruption(raw: string, valid: readonly Checklist[], errors: readonly unknown[]): void {
    const message = `[mochimono-check] 保存データの一部が壊れていたため読み飛ばしました（${errors.length}件）`;
    let backupKey: string;
    try {
      backupKey = this.nextCorruptedKey();
      this.storage.setItem(backupKey, raw);
    } catch (e) {
      // 退避できないときは本体を書き換えない（データを失わないように）
      this.logger.warn(`${message}。元のデータを退避できなかったため、保存データはそのままにします`, errors, e);
      this.report({ backedUp: false });
      return;
    }
    this.report({ backedUp: true });
    this.logger.warn(`${message}。元のデータは ${backupKey} に退避しました`, errors);
    try {
      this.write(valid);
    } catch (e) {
      this.logger.warn('[mochimono-check] 保存データを書き直せませんでした', e);
    }
  }

  private report(report: SkippedDataReport): void {
    if (this.reported) return;
    this.reported = true;
    this.pendingReport = report;
  }

  private nextCorruptedKey(): string {
    const base = `${CORRUPTED_KEY_PREFIX}${this.clock.now().toISOString()}`;
    let key = base;
    for (let n = 1; this.storage.getItem(key) !== null; n++) key = `${base}-${n}`;
    return key;
  }
}
