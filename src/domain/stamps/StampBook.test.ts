import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { STAMPS_PER_CARD, StampBook, stampVehicleIndex } from './StampBook';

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

describe('stampVehicleIndex（design.md 5.15）', () => {
  it('同じ日はいつも同じ番号で、0〜車両の数-1 におさまる。次の日は次の番号', () => {
    const a = stampVehicleIndex(d('2026-12-11'), 10);
    expect(stampVehicleIndex(d('2026-12-11'), 10)).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(10);
    expect(stampVehicleIndex(d('2026-12-12'), 10)).toBe((a + 1) % 10);
    expect(stampVehicleIndex(d('1969-12-31'), 10)).toBe(9);
  });

  it('車両の数が正の整数でなければ RangeError', () => {
    expect(() => stampVehicleIndex(d('2026-12-11'), 0)).toThrow(RangeError);
  });
});
