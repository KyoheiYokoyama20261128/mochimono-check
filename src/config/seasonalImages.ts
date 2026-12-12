import type { SeasonalDecoration } from '../domain/weather/seasonalScene';

/**
 * 季節の飾りの絵（design-advice.md 5.3b・Q-A48）。画像は public/seasonal/<名前>.png
 * （いらすとやを切り抜き・縮小。出典・作り方は docs/seasonal.md・scripts/make_seasonal.py）
 */
export interface SeasonalImages {
  /** 地面（空の下の端）に置く絵 */
  ground?: string;
  /** 空でゆれる絵（凧） */
  swaying?: string;
  /** 空の上の端から吊るして、振り子のようにゆらす絵（てるてる坊主。Q-A51） */
  hanging?: string;
  /** 舞い落ちる絵（順に使い回す）・数・秒数・表示の高さ（px。既定 18） */
  falling?: { images: readonly string[]; count: number; seconds: number; size?: number };
  /** 空のあちこちで、1つずつぱっと開いて消える絵（花火。Q-A51）と、1つが開いて消えるまでの秒数 */
  bursting?: { images: readonly string[]; seconds: number };
}

export const SEASONAL_IMAGES: Readonly<Record<SeasonalDecoration, SeasonalImages>> = {
  newYear: { ground: 'kadomatsu', swaying: 'kite' },
  // 1月・2月（節分を除く）。雪は天気が雪の日に空模様が降らせるので、飾りは地面だけ（Q-A51）
  snowman: { ground: 'snowman' },
  // 地面に笑う赤鬼のお面と豆の入った枡、空から豆が舞い落ちる（Q-A51）
  setsubun: { ground: 'setsubun', falling: { images: ['bean-1', 'bean-2', 'bean-3'], count: 9, seconds: 4.5, size: 11 } },
  hinamatsuri: { ground: 'hina', falling: { images: ['peach-flower'], count: 7, seconds: 6 } },
  sakura: { ground: 'sakura-tree', falling: { images: ['sakura-petal-1', 'sakura-petal-2', 'sakura-petal-3'], count: 12, seconds: 6.5 } },
  // こいのぼりは吹き流しの代わりに立てる（ポール・吹き流し・青い鯉・赤い鯉の4枚。KOINOBORI_IMAGES）
  koinobori: {},
  // 地面にあじさいとかたつむり、空にてるてる坊主が吊るされてゆれる（Q-A51）
  rainySeason: { ground: 'ajisai', hanging: 'teruteru' },
  tanabata: { ground: 'sasa' },
  // 七夕のあと8月まで。地面にひまわり、空で花火がぱっと開いては消える（Q-A51）
  summer: { ground: 'sunflower', bursting: { images: ['hanabi-1', 'hanabi-2', 'hanabi-3', 'hanabi-4', 'hanabi-5'], seconds: 2.4 } },
  // 空を横切る魔女と黒猫は不要として外した（Q-A50）
  halloween: { ground: 'pumpkin' },
  autumnLeaves: { ground: 'autumn-tree', falling: { images: ['momiji', 'ichou'], count: 8, seconds: 7 } },
  // 空のサンタのそりは不要として外した（Q-A50）
  christmas: { ground: 'xmas-tree' },
};

/** こいのぼりの絵（ポールと、風でなびく3つ。上から順） */
export const KOINOBORI_IMAGES = { pole: 'koi-pole', parts: ['streamer', 'blue', 'red'] as const };

/** 画像の URL（GitHub Pages では /mochimono-check/ の下） */
export const seasonalImageUrl = (name: string) => `${import.meta.env.BASE_URL}seasonal/${name}.png`;

/** 使う画像の名前のすべて（テストでファイルがあるか確かめる） */
export function allSeasonalImageNames(): string[] {
  const names = new Set<string>([KOINOBORI_IMAGES.pole, ...KOINOBORI_IMAGES.parts.map((p) => `koi-${p}`)]);
  for (const images of Object.values(SEASONAL_IMAGES)) {
    if (images.ground !== undefined) names.add(images.ground);
    if (images.swaying !== undefined) names.add(images.swaying);
    if (images.hanging !== undefined) names.add(images.hanging);
    for (const name of images.bursting?.images ?? []) names.add(name);
    for (const name of images.falling?.images ?? []) names.add(name);
  }
  return [...names];
}
