import { describe, expect, it } from 'vitest';
import { parseAdviceResponse, parseExtractResponse } from './relay';

const template = [{ id: 'note', label: 'ひとこと', instruction: 'x', maxLength: 20 }];

describe('parseAdviceResponse', () => {
  it('欄の文と関連する項目の番号を取り出す（範囲外・重複は捨てて並べ替える）', () => {
    expect(parseAdviceResponse({ sections: { note: ' 雨です。 ' }, relatedEntries: [2, 0, 2, 5, -1, 1.5, 'a'] }, template, 3)).toEqual({
      sections: { note: '雨です。' },
      relatedEntries: [0, 2],
    });
  });

  it.each([
    ['形が違う', null],
    ['欄がない', { sections: {} }],
    ['空', { sections: { note: ' ' } }],
    ['改行', { sections: { note: 'a\nb' } }],
    ['長すぎ', { sections: { note: 'あ'.repeat(21) } }],
  ])('%s は null', (_, v) => {
    expect(parseAdviceResponse(v, template, 0)).toBeNull();
  });

  it('relatedEntries が無ければ空', () => {
    expect(parseAdviceResponse({ sections: { note: 'a' } }, template, 3)?.relatedEntries).toEqual([]);
  });
});

describe('parseExtractResponse', () => {
  it('不正な行は捨て、月がなければ日も捨てる', () => {
    expect(
      parseExtractResponse({
        title: '12月',
        entries: [
          { month: 12, day: 3, heading: '行事', targets: ['さくら', 1], content: '発表会' },
          { month: 13, day: 3, content: 'お知らせ' },
          { heading: 'x' },
          'bad',
        ],
        notes: ' ',
      }),
    ).toEqual({
      title: '12月',
      entries: [
        { month: 12, day: 3, heading: '行事', targets: ['さくら'], content: '発表会' },
        { month: null, day: null, heading: '', targets: [], content: 'お知らせ' },
      ],
      notes: null,
    });
  });

  it('形が違えば null', () => {
    expect(parseExtractResponse({ entries: 'x' })).toBeNull();
  });
});
