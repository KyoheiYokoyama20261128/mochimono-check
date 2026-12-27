import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { STAMPS_PER_CARD, StampBook, stampVehicleId } from './StampBook';

const d = (text: string) => LocalDate.parse(text);
const at = new Date('2026-12-10T11:00:00Z');

function bookOf(count: number, from = '2026-12-01'): StampBook {
  let book = StampBook.empty();
  for (let i = 0; i < count; i++) book = book.withStamp(d(from).plusDays(i), at);
  return book;
}

describe('StampBook（design.md 5.15）', () => {
  it('1日1個。同じ日をもう一度押しても増えず、同じインスタンスを返す', () => {
    const book = StampBook.empty().withStamp(d('2026-12-11'), at);
    expect(book.count).toBe(1);
    expect(book.has(d('2026-12-11'))).toBe(true);
    expect(book.has(d('2026-12-12'))).toBe(false);
    expect(book.withStamp(d('2026-12-11'), new Date('2026-12-11T01:00:00Z'))).toBe(book);
  });

  it('日付の順に並べ、何番目かを数える（あとから前の日を押しても日付の順）', () => {
    const book = StampBook.empty()
      .withStamp(d('2026-12-11'), at)
      .withStamp(d('2026-12-09'), at)
      .withStamp(d('2026-12-10'), at);
    expect(book.stamps.map((s) => s.day.toString())).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    expect(book.ordinalOf(d('2026-12-11'))).toBe(3);
    expect(book.ordinalOf(d('2026-12-12'))).toBeNull();
  });

  it('同じ日が複数あれば先に押した方を残す', () => {
    const book = StampBook.of([
      { day: d('2026-12-11'), stampedAt: new Date('2026-12-10T12:00:00Z') },
      { day: d('2026-12-11'), stampedAt: new Date('2026-12-10T11:00:00Z') },
    ]);
    expect(book.count).toBe(1);
    expect(book.stamps[0]!.stampedAt).toEqual(new Date('2026-12-10T11:00:00Z'));
  });

  it('10個目・20個目のスタンプの日はお祝い（番号を返す）。それ以外は null', () => {
    const book = bookOf(20);
    expect(book.milestoneOn(d('2026-12-10'))).toBe(10);
    expect(book.milestoneOn(d('2026-12-20'))).toBe(20);
    expect(book.milestoneOn(d('2026-12-09'))).toBeNull();
    expect(book.milestoneOn(d('2026-12-25'))).toBeNull();
  });

  it('台紙は10個ずつ。1つも無ければ空の台紙を1枚', () => {
    expect(StampBook.empty().cards()).toEqual([[]]);
    expect(bookOf(10).cards().map((c) => c.length)).toEqual([10]);
    expect(bookOf(12).cards().map((c) => c.length)).toEqual([STAMPS_PER_CARD, 2]);
  });

  it('元の配列を変えても帳面は変わらない（イミュータブル）', () => {
    const stamps = [{ day: d('2026-12-11'), stampedAt: new Date(at.getTime()) }];
    const book = StampBook.of(stamps);
    stamps[0]!.stampedAt.setTime(0);
    expect(book.stamps[0]!.stampedAt).toEqual(at);
    expect(Object.isFrozen(book)).toBe(true);
  });
});

describe('StampBook.merge（design.md 5.21）', () => {
  const later = new Date('2026-12-20T00:00:00Z');
  it('無い日だけ足し、今ある日の記録は変えない', () => {
    const mine = StampBook.empty().withStamp(d('2026-12-11'), later);
    const merged = mine.merge(StampBook.empty().withStamp(d('2026-12-10'), at).withStamp(d('2026-12-11'), at));
    expect(merged.stamps.map((s) => [s.day.toString(), s.stampedAt])).toEqual([
      ['2026-12-10', at],
      ['2026-12-11', later],
    ]);
  });
  it('足すものが無ければ同じインスタンス', () => {
    const mine = StampBook.empty().withStamp(d('2026-12-11'), at);
    expect(mine.merge(StampBook.empty())).toBe(mine);
    expect(mine.merge(StampBook.empty().withStamp(d('2026-12-11'), later))).toBe(mine);
  });
});

describe('stampVehicleId（design.md 5.15）', () => {
  const old = { from: null, vehicleIds: ['a', 'b', 'c'] };
  const added = { from: d('2027-01-01'), vehicleIds: ['x', 'a', 'y', 'b', 'c'] };

  it('同じ日はいつも同じ車両で、次の日は次の車両。最後まで行ったら最初に戻る', () => {
    // 1970-01-01 が最初の車両
    expect(['1970-01-01', '1970-01-02', '1970-01-03', '1970-01-04'].map((x) => stampVehicleId(d(x), [old]))).toEqual(['a', 'b', 'c', 'a']);
    expect(stampVehicleId(d('1969-12-31'), [old])).toBe('c');
  });

  it('並びを足しても、始まる日より前の絵柄は変わらない。始まる日は新しい並びの最初の車両', () => {
    for (const x of ['2026-12-11', '2026-12-28', '2026-12-31']) {
      expect(stampVehicleId(d(x), [old, added])).toBe(stampVehicleId(d(x), [old]));
    }
    const days = ['2027-01-01', '2027-01-02', '2027-01-05', '2027-01-06'];
    expect(days.map((x) => stampVehicleId(d(x), [old, added]))).toEqual(['x', 'a', 'c', 'x']);
  });

  it('使う並びが無い・空なら RangeError', () => {
    expect(() => stampVehicleId(d('2026-12-11'), [])).toThrow(RangeError);
    expect(() => stampVehicleId(d('2026-12-11'), [added])).toThrow(RangeError);
    expect(() => stampVehicleId(d('2026-12-11'), [{ from: null, vehicleIds: [] }])).toThrow(RangeError);
  });
});
