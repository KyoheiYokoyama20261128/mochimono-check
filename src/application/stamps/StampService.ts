import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { StampBook } from '../../domain/stamps/StampBook';
import type { StampRepository } from './StampRepository';

/** スタンプ帳（design.md 5.15）。「取得 → 無ければ足して保存」の段取りだけ */
export class StampService {
  constructor(
    private readonly repository: StampRepository,
    private readonly clock: Clock,
  ) {}

  load(): Promise<StampBook> {
    return this.repository.load();
  }

  /** その日（チェック画面の対象日）のスタンプを押す。すでにあれば保存しない */
  async stamp(day: LocalDate): Promise<StampBook> {
    const current = await this.repository.load();
    if (current.has(day)) return current;
    return this.repository.addIfAbsent(day, this.clock.now());
  }

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }
}
