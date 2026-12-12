import type { SeasonalDecoration } from '../domain/weather/seasonalScene';

/**
 * 季節の飾りの絵（design-advice.md 5.3b・Q-A48）。画像は public/seasonal/<名前>.png
 * （いらすとやを切り抜き・縮小。出典・作り方は docs/seasonal.md・scripts/make_seasonal.py）
 */
export interface SeasonalImages {
  /** 地面（空の下の端）に置く絵 */
  ground?: string;
  /** 空を右から左へ横切る絵（左向き）と、横切る秒数 */
  flyer?: { image: string; seconds: number };
  /** 空でゆれる絵（凧） */
  swaying?: string;
  /** 舞い落ちる絵（順に使い回す）・数・秒数 */
  falling?: { images: readonly string[]; count: number; seconds: number };
}

export const SEASONAL_IMAGES: Readonly<Record<SeasonalDecoration, SeasonalImages>> = {
  newYear: { ground: 'kadomatsu', swaying: 'kite' },
  hinamatsuri: { ground: 'hina', falling: { images: ['peach-flower'], count: 7, seconds: 6 } },
  sakura: { ground: 'sakura-tree', falling: { images: ['sakura-petal-1', 'sakura-petal-2', 'sakura-petal-3'], count: 12, seconds: 6.5 } },
  // こいのぼりは吹き流しの代わりに立てる（ポール・吹き流し・青い鯉・赤い鯉の4枚。KOINOBORI_IMAGES）
  koinobori: {},
  tanabata: { ground: 'sasa' },
  halloween: { ground: 'pumpkin', flyer: { image: 'witch', seconds: 12 } },
  autumnLeaves: { ground: 'autumn-tree', falling: { images: ['momiji', 'ichou'], count: 8, seconds: 7 } },
  christmas: { ground: 'xmas-tree', flyer: { image: 'sleigh', seconds: 14 } },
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
    if (images.flyer !== undefined) names.add(images.flyer.image);
    for (const name of images.falling?.images ?? []) names.add(name);
  }
  return [...names];
}
