import { LocalDate } from '../shared/LocalDate';

/** 台紙1枚のマスの数（design.md 5.15） */
export const STAMPS_PER_CARD = 10;

/** その日のスタンプ（世帯で1日1個。design.md 5.15） */
export interface Stamp {
  readonly day: LocalDate;
  /** 押した日時（表示には使わない。記録だけ） */
  readonly stampedAt: Date;
}

const EPOCH = LocalDate.of(1970, 1, 1);

/**
 * スタンプの絵柄にする車両の番号（0〜count-1）。日付の通し番号を車両の数で割った余り。
 * 同じ日ならいつ見ても同じ車両になる（design.md 5.15）
 */
export function stampVehicleIndex(day: LocalDate, count: number): number {
  if (!Number.isInteger(count) || count <= 0) throw new RangeError(`count must be a positive integer: ${count}`);
  const n = EPOCH.daysBetween(day);
  return ((n % count) + count) % count;
}

/**
 * スタンプ帳（値オブジェクト。design.md 5.15）。日付の順に並べ、同じ日は1つだけ持つ。
 * 一度押したスタンプは消さない（消す操作を持たない）
 */
export class StampBook {
  private constructor(readonly stamps: readonly Stamp[]) {
    Object.freeze(this);
  }

  static empty(): StampBook {
    return new StampBook(Object.freeze([]));
  }

  /** 日付の順にそろえる。同じ日が複数あれば先に押した方を残す */
  static of(stamps: readonly Stamp[]): StampBook {
    const byDay = new Map<string, Stamp>();
    for (const s of stamps) {
      const key = s.day.toString();
      const existing = byDay.get(key);
      if (existing === undefined || s.stampedAt.getTime() < existing.stampedAt.getTime()) {
        byDay.set(key, { day: s.day, stampedAt: new Date(s.stampedAt.getTime()) });
      }
    }
    const sorted = [...byDay.values()].sort((a, b) => a.day.compareTo(b.day));
    return new StampBook(Object.freeze(sorted));
  }

  get count(): number {
    return this.stamps.length;
  }

  has(day: LocalDate): boolean {
    return this.stamps.some((s) => s.day.equals(day));
  }

  /** その日のスタンプを足した新しい帳面。すでにあれば同じインスタンス */
  withStamp(day: LocalDate, now: Date): StampBook {
    if (this.has(day)) return this;
    return StampBook.of([...this.stamps, { day, stampedAt: now }]);
  }

  /** 日付の順で何番目か（1から）。その日のスタンプが無ければ null */
  ordinalOf(day: LocalDate): number | null {
    const i = this.stamps.findIndex((s) => s.day.equals(day));
    return i < 0 ? null : i + 1;
  }

  /** その日のスタンプが10個目・20個目…ならその番号（お祝いする）。違えば null */
  milestoneOn(day: LocalDate): number | null {
    const n = this.ordinalOf(day);
    return n !== null && n % STAMPS_PER_CARD === 0 ? n : null;
  }

  /** 台紙（10個ずつ）。1つも無ければ空の台紙を1枚 */
  cards(): readonly (readonly Stamp[])[] {
    if (this.stamps.length === 0) return [[]];
    const cards: Stamp[][] = [];
    for (let i = 0; i < this.stamps.length; i += STAMPS_PER_CARD) cards.push(this.stamps.slice(i, i + STAMPS_PER_CARD));
    return cards;
  }
}
