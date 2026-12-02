import { describe, expect, it } from 'vitest';
import { pickNextVehicle, VEHICLES } from './vehicles';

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

  it('次の1台は電車・バスの全車両から選び、同じ車両を2回続けない', () => {
    expect(pickNextVehicle(VEHICLES, null, () => 0).id).toBe('odakyu-line');
    expect(pickNextVehicle(VEHICLES, null, () => 0.9999).id).toBe('keio-bus');
    expect(pickNextVehicle(VEHICLES, 'odakyu-line', () => 0).id).toBe('keio-line');
    // 乱数をずらすと全車両が選ばれ得る
    const seen = new Set(VEHICLES.map((_, i) => pickNextVehicle(VEHICLES, null, () => i / VEHICLES.length).id));
    expect(seen.size).toBe(VEHICLES.length);
    for (let i = 0; i < 50; i += 1) expect(pickNextVehicle(VEHICLES, 'keio-bus').id).not.toBe('keio-bus');
  });

  it('1台しかなければその車両', () => {
    const one = VEHICLES.slice(0, 1);
    expect(pickNextVehicle(one, one[0]!.id, () => 0.5).id).toBe(one[0]!.id);
  });
});
