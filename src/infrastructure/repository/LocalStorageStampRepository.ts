import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import type { MergeableStampRepository } from '../backup/RepositoryBackupStore';
import { StampMapper } from '../serialization/stamps/StampMapper';
import { LocalStorageKeyStore } from './LocalStorageKeyStore';
import type { StorageEventSource, StorageLike } from './LocalStorageChecklistRepository';

export const STAMPS_STORAGE_KEY = 'mochimono-check:stamps:v1';

/**
 * ローカルモードのスタンプ帳（端末ごと。design.md 5.15）。既存のリストとは別のキー。
 * 壊れていれば空として扱う（次に押したときに書き直す）。新しい形式なら読まず・上書きしない
 */
export class LocalStorageStampRepository implements MergeableStampRepository {
  private readonly store: LocalStorageKeyStore;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(storage: StorageLike, options: { eventSource?: StorageEventSource; logger?: Pick<Console, 'warn'> } = {}) {
    this.logger = options.logger ?? console;
    this.store = new LocalStorageKeyStore(storage, STAMPS_STORAGE_KEY, options.eventSource);
  }

  async load(): Promise<StampBook> {
    try {
      return this.store.read((raw) => StampMapper.fromRoot(raw)) ?? StampBook.empty();
    } catch (e) {
      if (e instanceof NewerDataVersionError) throw e;
      this.logger.warn('[mochimono-check] スタンプ帳が読めないため、空として扱います', e);
      return StampBook.empty();
    }
  }

  async addIfAbsent(day: LocalDate, now: Date): Promise<StampBook> {
    const current = await this.load();
    const next = current.withStamp(day, now);
    if (next !== current) this.store.write(StampMapper.toRoot(next));
    return next;
  }

  async mergeAll(book: StampBook): Promise<void> {
    const current = await this.load();
    const next = current.merge(book);
    if (next !== current) this.store.write(StampMapper.toRoot(next));
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }
}
