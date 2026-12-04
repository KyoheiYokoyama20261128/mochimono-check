import { describe, expect, it } from 'vitest';
import { normalizeForMatching } from './normalizeForMatching';

describe('normalizeForMatching', () => {
  it('全角英数は半角・英字は小文字、カタカナはひらがな、空白は除く', () => {
    expect(normalizeForMatching('Ｔシャツ')).toBe('tしゃつ');
    expect(normalizeForMatching('ｸﾂｼﾀ')).toBe('くつした');
    expect(normalizeForMatching(' サクラ　Ｂ組 ')).toBe('さくらb組');
  });

  it('漢字・ひらがなはそのまま', () => {
    expect(normalizeForMatching('靴下とくつした')).toBe('靴下とくつした');
  });
});
