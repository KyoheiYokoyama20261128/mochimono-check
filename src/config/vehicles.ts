/** 電車パレードの車両（design-advice.md 5.3。画像は public/vehicles/、出典・加工は docs/vehicles.md） */
export type VehicleKind = 'train' | 'bus';

export interface VehicleConfig {
  id: string;
  name: string;
  kind: VehicleKind;
  /** BASE_URL からの相対パス */
  image: string;
  /** 路線のラインカラー（バスは車体の帯の色）。吹き出しの色に使う */
  color: string;
  /** 2色目（新幹線の帯など） */
  accentColor?: string;
}

export const VEHICLES: readonly VehicleConfig[] = [
  { id: 'odakyu-line', name: '小田急線', kind: 'train', image: 'vehicles/odakyu-line.png', color: '#2288CC' },
  { id: 'keio-line', name: '京王線', kind: 'train', image: 'vehicles/keio-line.png', color: '#DD0077' },
  { id: 'kagayaki', name: 'かがやき', kind: 'train', image: 'vehicles/kagayaki.png', color: '#5AA9DC', accentColor: '#B87333' },
  { id: 'hayabusa', name: 'はやぶさ', kind: 'train', image: 'vehicles/hayabusa.png', color: '#00895A', accentColor: '#E8457C' },
  { id: 'komachi', name: 'こまち', kind: 'train', image: 'vehicles/komachi.png', color: '#C8102E' },
  { id: 'sobu-line', name: '総武線', kind: 'train', image: 'vehicles/sobu-line.png', color: '#FFD400' },
  { id: 'yamanote-line', name: '山手線', kind: 'train', image: 'vehicles/yamanote-line.png', color: '#9ACD32' },
  { id: 'chuo-rapid', name: '中央快速線', kind: 'train', image: 'vehicles/chuo-rapid.png', color: '#F15A22' },
  { id: 'odakyu-bus', name: '小田急バス', kind: 'bus', image: 'vehicles/odakyu-bus.png', color: '#D7141A' },
  { id: 'keio-bus', name: '京王バス', kind: 'bus', image: 'vehicles/keio-bus.png', color: '#2B3A8A' },
];

/** 走り方（秒）。1台ずつ、右端の外から左端の外まで。走り終えたら rest 秒あけて次の1台 */
export const PARADE_TIMING = {
  train: { run: 4 },
  bus: { run: 5 },
  rest: 1.5,
  /** タップで名前を出す時間（ミリ秒） */
  bubbleMs: 2000,
} as const;

/**
 * 次に走る1台をランダムに選ぶ（電車・バスの全車両から。同じ車両は2回続けない）。
 * random は 0 以上 1 未満を返す関数（テストでは固定の値を渡す）
 */
export function pickNextVehicle(
  vehicles: readonly VehicleConfig[],
  previousId: string | null,
  random: () => number = Math.random,
): VehicleConfig {
  const candidates = vehicles.length > 1 ? vehicles.filter((v) => v.id !== previousId) : vehicles;
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  const picked = candidates[index];
  if (picked === undefined) throw new Error('車両がありません');
  return picked;
}
