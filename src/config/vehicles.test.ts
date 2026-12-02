import { describe, expect, it } from 'vitest';
import { PARADE_TIMING, VEHICLES } from './vehicles';

// public/vehicles/ にある画像（ファイル名だけを見る。読み込みはしない）
const images = new Set(Object.keys(import.meta.glob('/public/vehicles/*.png')));

describe('VEHICLES', () => {
  it('id は重複せず、画像が public/vehicles/<id>.png にある', () => {
    expect(new Set(VEHICLES.map((v) => v.id)).size).toBe(VEHICLES.length);
    for (const v of VEHICLES) {
      expect(v.image).toBe(`vehicles/${v.id}.png`);
      expect(images.has(`/public/${v.image}`)).toBe(true);
      expect(v.color).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('各段の車両は1周のあいだに走り終える', () => {
    const trains = VEHICLES.filter((v) => v.kind === 'train').length;
    const buses = VEHICLES.filter((v) => v.kind === 'bus').length;
    expect(trains * PARADE_TIMING.train.gap).toBeLessThanOrEqual(PARADE_TIMING.cycle);
    expect(buses * PARADE_TIMING.bus.gap).toBeLessThanOrEqual(PARADE_TIMING.cycle);
  });
});
