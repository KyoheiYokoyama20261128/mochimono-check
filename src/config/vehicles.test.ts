import { describe, expect, it } from 'vitest';
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { hornOf, pickNextVehicle, runSeconds, VEHICLE_IMAGE_HEIGHT, VEHICLES } from './vehicles';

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

  it('imageWidth・高さが画像と合っている（PNG の IHDR を読む）', () => {
    for (const v of VEHICLES) {
      const png = readFileSync(`public/${v.image}`);
      expect([v.id, png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([v.id, v.imageWidth, VEHICLE_IMAGE_HEIGHT]);
    }
  });

  it('走る秒数は (帯の幅＋車両の幅) ÷ 速さ。長い編成ほど長い', () => {
    const sobu = VEHICLES.find((v) => v.id === 'sobu-line')!;
    expect(runSeconds({ ...sobu, imageWidth: 112 * 3, speed: 100 }, 380)).toBe(5);
    expect(runSeconds({ ...sobu, imageWidth: 112 * 6, speed: 100 }, 380)).toBeGreaterThan(5);
    for (const v of VEHICLES) {
      expect(runSeconds(v)).toBeGreaterThanOrEqual(3);
      expect(runSeconds(v)).toBeLessThanOrEqual(7);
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

  it('汽笛はバスがバス、新幹線（かがやき・はやぶさ・こまち・ドクターイエロー）が新幹線、ほかは在来線（Q-A47）', () => {
    const horns = Object.fromEntries(VEHICLES.map((v) => [v.id, hornOf(v)]));
    expect(horns['odakyu-bus']).toBe('horn-bus');
    expect(horns['keio-bus']).toBe('horn-bus');
    for (const id of ['kagayaki', 'hayabusa', 'komachi', 'doctor-yellow']) expect(horns[id]).toBe('horn-shinkansen');
    expect(horns['yamanote-line']).toBe('horn-local');
    // 速さ 220 の車両（新幹線）にだけ shinkansen を付ける
    for (const v of VEHICLES) expect(v.shinkansen === true).toBe(v.speed === 220);
  });
});
