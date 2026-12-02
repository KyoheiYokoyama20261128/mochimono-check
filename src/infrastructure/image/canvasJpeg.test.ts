import { describe, expect, it } from 'vitest';
import { fitSize } from './canvasJpeg';

describe('fitSize', () => {
  it('長辺を 1600px に縮め、比率を保つ。小さい画像は拡大しない', () => {
    expect(fitSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(0, 0)).toEqual({ width: 1, height: 1 });
  });
});
