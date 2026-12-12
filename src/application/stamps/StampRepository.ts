import type { StampBook } from '../../domain/stamps/StampBook';
import type { LocalDate } from '../../domain/shared/LocalDate';

/** スタンプ帳の保存先（ローカル: 端末ごと、共有: 世帯で1冊。design.md 5.15） */
export interface StampRepository {
  /** 保存されていなければ空の帳面 */
  load(): Promise<StampBook>;
  /** その日のスタンプが無ければ足す（あれば何もしない）。保存後の帳面を返す */
  addIfAbsent(day: LocalDate, now: Date): Promise<StampBook>;
  /** 変更の通知（相手が押したスタンプも）。戻り値で解除 */
  subscribe(listener: () => void): () => void;
}
