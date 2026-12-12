import { describe, expect, it } from 'vitest';
import { SEASONAL_PERIODS } from '../domain/weather/seasonalScene';
import { allSeasonalImageNames, SEASONAL_IMAGES } from './seasonalImages';

// public/seasonal/ にある画像（ファイル名だけを見る。読み込みはしない）
const files = new Set(Object.keys(import.meta.glob('/public/seasonal/*.png')));

describe('SEASONAL_IMAGES', () => {
  it('使う画像はすべて public/seasonal/<名前>.png にあり、使わない画像は置いていない', () => {
    const names = allSeasonalImageNames();
    for (const name of names) expect(files.has(`/public/seasonal/${name}.png`), name).toBe(true);
    expect(files.size).toBe(names.length);
  });

  it('すべての季節の飾りに絵がある（こいのぼりはポールと3つの絵で別に描く）', () => {
    for (const { decoration } of SEASONAL_PERIODS) {
      const images = SEASONAL_IMAGES[decoration];
      if (decoration === 'koinobori') continue;
      expect(images.ground ?? images.falling ?? images.swaying ?? images.hanging ?? images.bursting, decoration).toBeDefined();
    }
  });
});
