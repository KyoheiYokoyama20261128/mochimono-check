import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { AudienceKeywords, normalizeAudienceText } from './AudienceKeywords';

describe('AudienceKeywords', () => {
  const kw = AudienceKeywords.of(['さくら組', '幼児', '3歳児', '各クラス', '全体']);

  it('対象が空なら表示する', () => {
    expect(kw.isTargetOf([])).toBe(true);
  });

  it('語が未登録なら絞り込まない', () => {
    expect(AudienceKeywords.empty().isTargetOf(['ばら組'])).toBe(true);
  });

  it.each([['さくら組'], ['さくらぐみ'], ['サクラ組'], ['ｻｸﾗ'], ['さくら 組'], ['幼児クラス'], ['３歳児'], ['各クラス'], ['全体']])(
    '%s は自分向け',
    (target) => {
      expect(kw.isTargetOf([target])).toBe(true);
    },
  );

  it('他のクラスだけなら表示しない', () => {
    expect(kw.isTargetOf(['ばら組', '乳児'])).toBe(false);
  });

  it('対象のどれかに含まれれば表示する', () => {
    expect(kw.isTargetOf(['ばら組', 'さくら組'])).toBe(true);
  });

  it('正規化はカタカナ→ひらがな・NFKC・空白除去・小文字', () => {
    expect(normalizeAudienceText('サクラ　Ｂ組')).toBe('さくらb組');
  });

  it('前後空白・空・重複（表記ゆれ込み）を除く', () => {
    expect(AudienceKeywords.of([' さくら ', '', 'サクラ組', '幼児']).words).toEqual(['さくら', '幼児']);
  });

  it('「、」「,」「・」「/」で区切って複数の語にする', () => {
    expect(AudienceKeywords.of(['さくら、幼児', '各クラス,全体・3歳児／年少']).words).toEqual(['さくら', '幼児', '各クラス', '全体', '3歳児', '年少']);
  });

  it('区切った語でも絞り込める（「さくら、幼児」で「さくら、すみれ」向けが出る）', () => {
    const k = AudienceKeywords.of(['さくら、幼児']);
    expect(k.isTargetOf(['さくら', 'すみれ', 'ゆり'])).toBe(true);
    expect(k.isTargetOf(['うめ'])).toBe(false);
  });

  it('find は表記ゆれを吸収して登録した語を返し、only は条件に合う語だけにする', () => {
    expect(kw.find('サクラ')).toBe('さくら組');
    expect(kw.find('ばら')).toBeNull();
    expect(kw.only((w) => w !== '幼児').words).toEqual(['さくら組', '3歳児', '各クラス', '全体']);
  });

  it('長すぎ・多すぎは ValidationError', () => {
    expect(() => AudienceKeywords.of(['あ'.repeat(21)])).toThrow(ValidationError);
    expect(() => AudienceKeywords.of(Array.from({ length: 21 }, (_, i) => `語${i}`))).toThrow(ValidationError);
    expect(AudienceKeywords.of(['あ'.repeat(20)]).words).toHaveLength(1);
  });

  it('with / without', () => {
    const k = AudienceKeywords.empty().with('全体').with('幼児').without('全体');
    expect(k.words).toEqual(['幼児']);
  });

  it('「組」だけの語は外さない', () => {
    expect(AudienceKeywords.of(['組']).isTargetOf(['さくら組'])).toBe(true);
  });
});
