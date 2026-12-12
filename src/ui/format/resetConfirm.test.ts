import { describe, expect, it } from 'vitest';
import { resetConfirmText } from './resetConfirm';

describe('resetConfirmText（design.md 5.10・5.13）', () => {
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

  it('スキップ中の持ち物があれば、元に戻ることも出す', () => {
    expect(resetConfirmText('保育園', 2, 1, 1)).toEqual({
      title: 'チェックをすべて外しますか？',
      message: '「保育園」の2個のチェックが外れます。「今回なし」（1個）も元に戻ります。終わった今回だけの持ち物（1個）を削除します。',
    });
  });

  it('チェックが0件でスキップだけ: スキップが元に戻ることを出す', () => {
    expect(resetConfirmText('保育園', 0, 0, 2)).toEqual({
      title: 'リセットしますか？',
      message: '「保育園」の「今回なし」（2個）が元に戻ります。',
    });
  });
});
