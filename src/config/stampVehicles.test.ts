/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../domain/shared/LocalDate';
import { StampBook, stampVehicleId } from '../domain/stamps/StampBook';
import { collectVehicles } from '../domain/stamps/VehicleCollection';
import { STAMP_ROTATIONS, STAMP_VEHICLES } from './stampVehicles';
import { VEHICLE_IMAGE_HEIGHT, VEHICLES } from './vehicles';

const ids = STAMP_VEHICLES.map((v) => v.id);

describe('STAMP_VEHICLES（design.md 5.15・5.20）', () => {
  it('33種類で重複が無く、画像がある（高さはパレードの車両と同じ）', () => {
    expect(ids).toHaveLength(33);
    expect(new Set(ids).size).toBe(33);
    expect(new Set(STAMP_VEHICLES.map((v) => v.name)).size).toBe(33);
    for (const v of STAMP_VEHICLES) {
      expect(v.color).toMatch(/^#[0-9A-F]{6}$/);
      expect([v.id, readFileSync(`public/${v.image}`).readUInt32BE(20)]).toEqual([v.id, VEHICLE_IMAGE_HEIGHT]);
    }
  });

  it('漢字・数字・英字の入った名前には読みがなが付いている', () => {
    for (const v of STAMP_VEHICLES) {
      expect([v.name, v.reading !== undefined]).toEqual([v.name, !/^[ぁ-んァ-ヶー・]+$/.test(v.name)]);
    }
  });

  it('パレードで走るのは12種類だけ。どれもスタンプにもある', () => {
    expect(VEHICLES).toHaveLength(12);
    for (const v of VEHICLES) expect(ids).toContain(v.id);
  });
});

describe('STAMP_ROTATIONS', () => {
  it('2026年までの絵柄は今までと同じ（車両を増やす前の決め方）', () => {
    const old = [
      'odakyu-line', 'keio-line', 'kagayaki', 'hayabusa', 'komachi',
      'sobu-line', 'yamanote-line', 'chuo-rapid', 'odakyu-bus', 'keio-bus',
    ];
    const before = (day: LocalDate) => old[LocalDate.of(1970, 1, 1).daysBetween(day) % 10];
    for (let day = LocalDate.of(2026, 12, 1); day.compareTo(LocalDate.of(2027, 1, 1)) < 0; day = day.plusDays(1)) {
      expect([day.toString(), stampVehicleId(day, STAMP_ROTATIONS)]).toEqual([day.toString(), before(day)]);
    }
  });

  it('2027年からは33種類を1回ずつ使う', () => {
    expect([...STAMP_ROTATIONS.at(-1)!.vehicleIds].sort()).toEqual([...ids].sort());
  });

  it('平日だけ押しても、2か月で全種類、7か月半で全部が金になる（曜日で出ない車両ができない）', () => {
    const weekdays = (days: number) =>
      StampBook.of(
        Array.from({ length: days }, (_, i) => LocalDate.of(2027, 1, 1).plusDays(i))
          .filter((day) => day.dayOfWeek() !== 0 && day.dayOfWeek() !== 6)
          .map((day) => ({ day, stampedAt: new Date(0) })),
      );
    expect(collectVehicles(weekdays(66), STAMP_ROTATIONS, ids).filter((v) => v.count === 0)).toEqual([]);
    expect(collectVehicles(weekdays(231), STAMP_ROTATIONS, ids).filter((v) => v.medal !== 'gold')).toEqual([]);
  });
});
