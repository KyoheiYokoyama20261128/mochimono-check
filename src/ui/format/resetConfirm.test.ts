import { describe, expect, it } from 'vitest';
import { resetConfirmText } from './resetConfirm';

describe('resetConfirmText（design.md 5.10）', () => {
  it('チェックだけ: 今までどおり', () => {
    expect(resetConfirmText('保育園', 3, 0)).toEqual({
      title: 'チェックをすべて外しますか？',
      message: '「保育園」の3個のチェックが外れます。',
    });
  });

  it('チェックと終わった持ち物: 削除する個数も出す', () => {
    expect(resetConfirmText('保育園', 3, 2)).toEqual({
      title: 'チェックをすべて外しますか？',
      message: '「保育園」の3個のチェックが外れます。終わった今回だけの持ち物（2個）を削除します。',
    });
  });

  it('チェックが0件で終わった持ち物だけ: 削除だけを出す', () => {
    expect(resetConfirmText('保育園', 0, 1)).toEqual({
      title: 'リセットしますか？',
      message: '「保育園」の終わった今回だけの持ち物（1個）を削除します。',
    });
  });
});
