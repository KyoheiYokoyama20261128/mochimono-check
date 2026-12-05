import { describe, expect, it } from 'vitest';
import { itemNameFromInfo } from './itemFromInfo';

describe('itemNameFromInfo（design.md 5.10）', () => {
  it('短い内容はそのまま', () => {
    expect(itemNameFromInfo('お弁当')).toBe('お弁当');
  });

  it('改行・続く空白（全角も）を1つの空白にまとめ、前後の空白を除く', () => {
    expect(itemNameFromInfo('  体操服\n\n赤白帽　　水筒 ')).toBe('体操服 赤白帽 水筒');
  });

  it('30文字（コードポイント単位）までに切る。切った後の末尾の空白も除く', () => {
    const long = 'あ'.repeat(29) + ' いうえお';
    expect(itemNameFromInfo(long)).toBe('あ'.repeat(29));
    expect([...itemNameFromInfo('😀'.repeat(40))]).toHaveLength(30);
  });
});
