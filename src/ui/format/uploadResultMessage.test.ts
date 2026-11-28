import { describe, expect, it } from 'vitest';
import { uploadResultMessage } from './uploadResultMessage';

describe('uploadResultMessage', () => {
  it('移した件数', () => {
    expect(uploadResultMessage({ imported: 3, skipped: 0 })).toBe('3件のリストを共有に移しました');
  });

  it('飛ばした分があれば添える', () => {
    expect(uploadResultMessage({ imported: 1, skipped: 2 })).toBe('1件のリストを共有に移しました（2件はすでに共有済みでした）');
  });

  it('全部すでに共有済み（2回押した）', () => {
    expect(uploadResultMessage({ imported: 0, skipped: 3 })).toBe('3件のリストはすべて共有済みでした');
  });

  it('0件', () => {
    expect(uploadResultMessage({ imported: 0, skipped: 0 })).toBe('移すリストはありませんでした');
  });
});
