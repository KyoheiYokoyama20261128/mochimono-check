import { describe, expect, it } from 'vitest';
import { isPushMessage } from '../../../contract/push';
import { partnerReadyNotice, testNotice } from './pushNotices';

const list = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: '保育園' };

describe('partnerReadyNotice', () => {
  it('リスト名と準備OKにした人の表示名を入れ、そのリストのチェック画面を開く', () => {
    const n = partnerReadyNotice('パパ', list);
    expect(n).toEqual({
      title: '「保育園」準備OK',
      body: 'パパが準備OKにしました',
      path: `/lists/${list.id}`,
      tag: `partnerReady:${list.id}`,
    });
    // Service Worker が受け付ける形
    expect(isPushMessage(n)).toBe(true);
  });
});

describe('testNotice', () => {
  it('一覧を開く「通知のテスト」', () => {
    const n = testNotice();
    expect(n.title).toBe('通知のテスト');
    expect(n.path).toBe('/');
    expect(isPushMessage(n)).toBe(true);
  });
});
