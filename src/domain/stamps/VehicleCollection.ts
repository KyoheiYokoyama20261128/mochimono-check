import { stampVehicleId, type StampBook, type StampRotation } from './StampBook';

/** 電車図鑑のメダル（design.md 5.20）。同じ車両のスタンプをもらった回数で決まる */
export type Medal = 'bronze' | 'silver' | 'gold';

/** メダルごとの必要な回数（少ない順） */
export const MEDAL_COUNTS: readonly { readonly medal: Medal; readonly count: number }[] = [
  { medal: 'bronze', count: 1 },
  { medal: 'silver', count: 3 },
  { medal: 'gold', count: 5 },
];

/** 電車図鑑の1両。保存はせず、スタンプの日付から数える */
export interface CollectedVehicle {
  readonly vehicleId: string;
  /** その車両のスタンプをもらった回数（0 ならまだ持っていない） */
  readonly count: number;
  /** 今のメダル。まだ持っていなければ null */
  readonly medal: Medal | null;
  /** 次のメダルと、あと何回か。金なら null */
  readonly next: { readonly medal: Medal; readonly remaining: number } | null;
}

/** スタンプ帳から電車図鑑を作る。vehicleIds の順に並べる */
export function collectVehicles(
  book: StampBook,
  rotations: readonly StampRotation[],
  vehicleIds: readonly string[],
): readonly CollectedVehicle[] {
  const counts = new Map<string, number>();
  for (const { day } of book.stamps) {
    const id = stampVehicleId(day, rotations);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return vehicleIds.map((vehicleId) => {
    const count = counts.get(vehicleId) ?? 0;
    const next = MEDAL_COUNTS.find((m) => m.count > count);
    return {
      vehicleId,
      count,
      medal: MEDAL_COUNTS.filter((m) => m.count <= count).at(-1)?.medal ?? null,
      next: next === undefined ? null : { medal: next.medal, remaining: next.count - count },
    };
  });
}
