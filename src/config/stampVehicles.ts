import { LocalDate } from '../domain/shared/LocalDate';
import type { StampRotation } from '../domain/stamps/StampBook';
import { VEHICLES, type Vehicle } from './vehicles';

/**
 * スタンプ（design.md 5.15）と電車図鑑（5.20）の車両。パレードの10種類に、スタンプ・図鑑だけの車両を足したもの。
 * 画像は public/vehicles/、出典・加工は docs/vehicles.md
 */
export interface StampVehicle extends Vehicle {
  /** 読みがな。名前がひらがな・カタカナだけなら付けない。長い名前は読みにくいところだけ */
  reading?: string;
}

/** パレードの車両をそのまま使う */
function parade(id: string, reading?: string): StampVehicle {
  const v = VEHICLES.find((x) => x.id === id);
  if (v === undefined) throw new Error(`車両がありません: ${id}`);
  return { ...v, reading };
}

function added(id: string, name: string, color: string, options: Pick<StampVehicle, 'reading' | 'shinkansen'> = {}): StampVehicle {
  return { id, name, kind: 'train', image: `vehicles/${id}.png`, color, ...options };
}

/** 電車図鑑に並べる順（新幹線 → 特急など → 通勤電車 → バス） */
export const STAMP_VEHICLES: readonly StampVehicle[] = [
  parade('hayabusa'),
  parade('komachi'),
  parade('kagayaki'),
  added('doctor-yellow', 'ドクターイエロー', '#F2B800', { shinkansen: true }),
  added('0-kei', '0系', '#1F4E9E', { reading: 'ゼロけい', shinkansen: true }),
  added('100-kei', '100系', '#1F4E9E', { reading: 'ひゃくけい', shinkansen: true }),
  added('300-kei', '300系', '#1F4E9E', { reading: 'さんびゃくけい', shinkansen: true }),
  added('500-kei', '500系', '#6C8FE0', { reading: 'ごひゃくけい', shinkansen: true }),
  added('700-kei', '700系', '#1F5FA8', { reading: 'ななひゃくけい', shinkansen: true }),
  added('rail-star', 'レールスター', '#F08C00', { shinkansen: true }),
  added('tsubasa', 'つばさ', '#2FA58F', { shinkansen: true }),
  added('max', 'Max', '#F2B800', { reading: 'マックス', shinkansen: true }),
  added('asama', 'あさま', '#D81E4A', { shinkansen: true }),
  added('tsubame', 'つばめ', '#C4161C', { shinkansen: true }),
  added('mizuho-sakura', 'みずほ・さくら', '#4FA9CF', { shinkansen: true }),
  added('romancecar', 'ロマンスカー VSE', '#D7262E', { reading: 'ブイエスイー' }),
  added('romancecar-gse', 'ロマンスカー GSE', '#D8342F', { reading: 'ジーエスイー' }),
  added('romancecar-mse', 'ロマンスカー MSE', '#4D86C6', { reading: 'エムエスイー' }),
  added('azusa', 'あずさ', '#8E7CC3'),
  added('super-view-odoriko', 'スーパービュー踊り子', '#1FAE9E', { reading: 'おどりこ' }),
  added('freight', '貨物列車', '#8E1F2B', { reading: 'かもつれっしゃ' }),
  added('steam', '蒸気機関車', '#4A4F55', { reading: 'じょうききかんしゃ' }),
  added('yui-rail', 'ゆいレール', '#C8322B'),
  added('tram', '路面電車', '#D7141A', { reading: 'ろめんでんしゃ' }),
  parade('keio-line', 'けいおうせん'),
  parade('odakyu-line', 'おだきゅうせん'),
  parade('yamanote-line', 'やまのてせん'),
  parade('chuo-rapid', 'ちゅうおうかいそくせん'),
  parade('sobu-line', 'そうぶせん'),
  added('nanbu-line', '南武線', '#E8A800', { reading: 'なんぶせん' }),
  added('shinjuku-line', '都営新宿線', '#7DB51C', { reading: 'とえいしんじゅくせん' }),
  parade('keio-bus', 'けいおうバス'),
  parade('odakyu-bus', 'おだきゅうバス'),
];

/**
 * スタンプの絵柄の並び（1日に1つずつ）。もうもらったスタンプの絵柄が変わらないよう、前の並びは書き換えない。
 * 車両を足すときは、公開する日より後の日付から始まる並びを足す
 */
export const STAMP_ROTATIONS: readonly StampRotation[] = [
  {
    from: null,
    vehicleIds: [
      'odakyu-line', 'keio-line', 'kagayaki', 'hayabusa', 'komachi',
      'sobu-line', 'yamanote-line', 'chuo-rapid', 'odakyu-bus', 'keio-bus',
    ],
  },
  {
    // 33種類。同じ種類が続かないように混ぜる
    from: LocalDate.of(2027, 1, 1),
    vehicleIds: [
      '0-kei', 'keio-line', 'yui-rail', 'doctor-yellow', 'romancecar', 'yamanote-line',
      '500-kei', 'super-view-odoriko', 'steam', 'hayabusa', 'freight', 'tsubame', 'romancecar-gse', 'odakyu-bus', 'romancecar-mse',
      'azusa', 'max', 'sobu-line', 'rail-star', 'tram', 'kagayaki',
      'nanbu-line', '700-kei', 'chuo-rapid', 'tsubasa', 'shinjuku-line', 'komachi',
      '100-kei', 'odakyu-line', 'mizuho-sakura', 'keio-bus', 'asama', '300-kei',
    ],
  },
];

const BY_ID = new Map(STAMP_VEHICLES.map((v) => [v.id, v]));

export function stampVehicleById(id: string): StampVehicle {
  const v = BY_ID.get(id);
  if (v === undefined) throw new Error(`車両がありません: ${id}`);
  return v;
}
