import type { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import type { MergeableStampRepository } from '../backup/RepositoryBackupStore';

/** メモリに持つスタンプ帳（テスト・localStorage が使えない環境） */
export class InMemoryStampRepository implements MergeableStampRepository {
  private book: StampBook;
  private readonly listeners = new Set<() => void>();

  constructor(initial: StampBook = StampBook.empty()) {
    this.book = initial;
  }

  async load(): Promise<StampBook> {
    return this.book;
  }

  async addIfAbsent(day: LocalDate, now: Date): Promise<StampBook> {
    this.replace(this.book.withStamp(day, now));
    return this.book;
  }

  async mergeAll(book: StampBook): Promise<void> {
    this.replace(this.book.merge(book));
  }

  private replace(next: StampBook): void {
    if (next === this.book) return;
    this.book = next;
    for (const l of [...this.listeners]) l();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
