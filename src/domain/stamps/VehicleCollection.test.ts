import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { StampBook } from './StampBook';
import { collectVehicles } from './VehicleCollection';

const start = LocalDate.of(2027, 1, 1);
const at = new Date('2027-01-01T10:00:00.000Z');
/** 1日目から順に使う並び。同じ車両だけにすると、日数がそのまま回数になる */
const only = [{ from: null, vehicleIds: ['a'] }];
const bookOf = (days: number) => StampBook.of(Array.from({ length: days }, (_, i) => ({ day: start.plusDays(i), stampedAt: at })));

describe('collectVehicles（design.md 5.20）', () => {
  it.each([
    [0, null, { medal: 'bronze', remaining: 1 }],
    [1, 'bronze', { medal: 'silver', remaining: 2 }],
    [2, 'bronze', { medal: 'silver', remaining: 1 }],
    [3, 'silver', { medal: 'gold', remaining: 2 }],
    [4, 'silver', { medal: 'gold', remaining: 1 }],
    [5, 'gold', null],
    [6, 'gold', null],
  ])('%i回もらった車両のメダルは %s', (count, medal, next) => {
    expect(collectVehicles(bookOf(count), only, ['a'])).toEqual([{ vehicleId: 'a', count, medal, next }]);
  });

  it('並びが変わる前のスタンプも、同じ車両なら合わせて数える。順番は渡した車両の順', () => {
    const rotations = [
      { from: null, vehicleIds: ['a'] },
      { from: start.plusDays(2), vehicleIds: ['b', 'a', 'c'] },
    ];
    // a, a | b, a
    const collected = collectVehicles(bookOf(4), rotations, ['c', 'b', 'a']);
    expect(collected.map((v) => [v.vehicleId, v.count])).toEqual([['c', 0], ['b', 1], ['a', 3]]);
  });
});
