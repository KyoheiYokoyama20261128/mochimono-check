import type { HornKind } from '../application/SoundFeedback';

/** 電車パレードの車両（design-advice.md 5.3。画像は public/vehicles/、出典・加工は docs/vehicles.md） */
export type VehicleKind = 'train' | 'bus';

/** 車両の名前と絵（パレード・スタンプ・電車図鑑で共通） */
export interface Vehicle {
  id: string;
  name: string;
  kind: VehicleKind;
  /** BASE_URL からの相対パス */
  image: string;
  /** 路線のラインカラー（バスは車体の帯の色）。吹き出しの色に使う */
  color: string;
  /** 2色目（新幹線の帯など） */
  accentColor?: string;
  /** 新幹線。タップの汽笛を新幹線の音にする（hornOf。Q-A47） */
  shinkansen?: boolean;
}

/** 電車パレードで走る車両。スタンプ・電車図鑑だけの車両は stampVehicles.ts（パレードには足さない。design.md Q37） */
export interface VehicleConfig extends Vehicle {
  /** 画像の幅（px。高さはどれも 112px）。走る時間の計算に使う。画像を作り直したら合わせる（テストで確かめる） */
  imageWidth: number;
  /** 走る速さ（画面上の px/秒）。省略時は種類ごとの既定（PARADE_TIMING.speed） */
  speed?: number;
}

/** タップで鳴らす汽笛の種類（design-advice.md 5.3・Q-A47）。バスはバス、新幹線は新幹線、ほかは在来線 */
export function hornOf(vehicle: Pick<Vehicle, 'kind' | 'shinkansen'>): HornKind {
  if (vehicle.kind === 'bus') return 'horn-bus';
  return vehicle.shinkansen === true ? 'horn-shinkansen' : 'horn-local';
}

/** 車両画像の高さ（px） */
export const VEHICLE_IMAGE_HEIGHT = 112;

export const VEHICLES: readonly VehicleConfig[] = [
  { id: 'odakyu-line', name: '小田急線', kind: 'train', image: 'vehicles/odakyu-line.png', color: '#2288CC', imageWidth: 490 },
  { id: 'keio-line', name: '京王線', kind: 'train', image: 'vehicles/keio-line.png', color: '#DD0077', imageWidth: 490 },
  { id: 'kagayaki', name: 'かがやき', kind: 'train', image: 'vehicles/kagayaki.png', color: '#5AA9DC', accentColor: '#B87333', imageWidth: 1288, speed: 220, shinkansen: true },
  { id: 'hayabusa', name: 'はやぶさ', kind: 'train', image: 'vehicles/hayabusa.png', color: '#00895A', accentColor: '#E8457C', imageWidth: 1144, speed: 220, shinkansen: true },
  { id: 'komachi', name: 'こまち', kind: 'train', image: 'vehicles/komachi.png', color: '#C8102E', imageWidth: 1152, speed: 220, shinkansen: true },
  { id: 'doctor-yellow', name: 'ドクターイエロー', kind: 'train', image: 'vehicles/doctor-yellow.png', color: '#F2B800', accentColor: '#1D5FB4', imageWidth: 1248, speed: 220, shinkansen: true },
  { id: 'sobu-line', name: '総武線', kind: 'train', image: 'vehicles/sobu-line.png', color: '#FFD400', imageWidth: 490 },
  { id: 'yamanote-line', name: '山手線', kind: 'train', image: 'vehicles/yamanote-line.png', color: '#9ACD32', imageWidth: 490 },
  { id: 'chuo-rapid', name: '中央快速線', kind: 'train', image: 'vehicles/chuo-rapid.png', color: '#F15A22', imageWidth: 490 },
  { id: 'romancecar-gse', name: 'ロマンスカー GSE', kind: 'train', image: 'vehicles/romancecar-gse.png', color: '#D8342F', imageWidth: 1200 },
  { id: 'romancecar-mse', name: 'ロマンスカー MSE', kind: 'train', image: 'vehicles/romancecar-mse.png', color: '#4D86C6', imageWidth: 1242 },
  { id: 'odakyu-bus', name: '小田急バス', kind: 'bus', image: 'vehicles/odakyu-bus.png', color: '#D7141A', imageWidth: 261 },
  { id: 'keio-bus', name: '京王バス', kind: 'bus', image: 'vehicles/keio-bus.png', color: '#2B3A8A', imageWidth: 261 },
];

/** 画面に出す高さ（px） */
export const VEHICLE_DISPLAY_HEIGHT: Record<VehicleKind, number> = { train: 40, bus: 44 };

/** 走り方。1台ずつ、左端の外から右端の外まで同じ速さで。走り終えたら rest 秒あけて次の1台 */
export const PARADE_TIMING = {
  /** 既定の速さ（画面上の px/秒） */
  speed: { train: 130, bus: 100 } satisfies Record<VehicleKind, number>,
  /** 帯の幅の目安（px。スマホの画面幅） */
  laneWidth: 400,
  rest: 1.5,
  /** タップで名前を出す時間（ミリ秒） */
  bubbleMs: 2000,
} as const;

/** 画面上の車両の幅（px） */
export function vehicleDisplayWidth(v: VehicleConfig): number {
  return (v.imageWidth * VEHICLE_DISPLAY_HEIGHT[v.kind]) / VEHICLE_IMAGE_HEIGHT;
}

/** 左端の外から右端の外まで走る秒数（長い編成ほど長く。速さは同じ） */
export function runSeconds(v: VehicleConfig, laneWidth: number = PARADE_TIMING.laneWidth): number {
  const speed = v.speed ?? PARADE_TIMING.speed[v.kind];
  return Math.round(((laneWidth + vehicleDisplayWidth(v)) / speed) * 10) / 10;
}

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
