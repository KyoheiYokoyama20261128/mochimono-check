import type { StampRepository } from '../../application/stamps/StampRepository';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';

/** メモリに持つスタンプ帳（テスト・localStorage が使えない環境） */
export class InMemoryStampRepository implements StampRepository {
  private book: StampBook;
  private readonly listeners = new Set<() => void>();

  constructor(initial: StampBook = StampBook.empty()) {
    this.book = initial;
  }

  async load(): Promise<StampBook> {
    return this.book;
  }

  async addIfAbsent(day: LocalDate, now: Date): Promise<StampBook> {
    const next = this.book.withStamp(day, now);
    if (next !== this.book) {
      this.book = next;
      for (const l of [...this.listeners]) l();
    }
    return this.book;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
