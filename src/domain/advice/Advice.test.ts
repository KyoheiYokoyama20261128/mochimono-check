import { describe, expect, it } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { LocalDate } from '../shared/LocalDate';
import { Advice, basisOf, InvalidAdviceError, RegenerationLimitError } from './Advice';
import { AdviceTemplate } from './AdviceTemplate';
import { context, entry } from './testHelpers';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);
const at = new Date('2026-12-01T12:00:00Z');

function make(text: unknown = '雨の予報です。', regenerationCount?: number): Advice {
  const ctx = context();
  return Advice.create({
    checklistId: 'list-1',
    date: LocalDate.of(2026, 12, 2),
    template,
    texts: { note: text as string },
    source: 'rule',
    fallbackReason: null,
    basis: basisOf(ctx, []),
    generatedAt: at,
    regenerationCount,
  });
}

describe('Advice', () => {
  it('テンプレートの欄の見出しも一緒に持つ', () => {
    const a = make('  雨の予報です。  ');
    expect(a.sections).toEqual([{ id: 'note', label: 'ひとこと', text: '雨の予報です。' }]);
    expect(a.regenerationCount).toBe(0);
    expect(a.generatedAt).toEqual(at);
  });

  it.each([[123], [''], ['  '], ['一行目\n二行目'], ['あ'.repeat(101)]])('不正な文 %j は InvalidAdviceError', (t) => {
    expect(() => make(t)).toThrow(InvalidAdviceError);
  });

  it('ちょうど maxLength 文字は通る', () => {
    expect(make('あ'.repeat(100)).sections[0]?.text).toHaveLength(100);
  });

  it('toSnapshot → restore で同じになる', () => {
    const a = make();
    expect(Advice.restore(a.toSnapshot())).toEqual(a);
  });

  it('作り直しは前の版 + 1、上限を超えると RegenerationLimitError', () => {
    const first = make();
    const second = make('別の文です。').asRegenerationOf(first, 3);
    expect(second.regenerationCount).toBe(1);
    const at3 = make('三回目').asRegenerationOf(make('x', 2), 3);
    expect(at3.regenerationCount).toBe(3);
    expect(() => make('四回目').asRegenerationOf(make('x', 3), 3)).toThrow(RegenerationLimitError);
  });

  it('前の版が無ければ 0 回', () => {
    expect(make().asRegenerationOf(null, 3).regenerationCount).toBe(0);
  });
});

describe('basisOf', () => {
  it('天気と項目を写し、関連の印をつける', () => {
    const ctx = context({ entries: [entry('a'), entry('b')], notices: [entry('n', { heading: 'お知らせ' })] });
    const b = basisOf(ctx, [1]);
    expect(b.listName).toBe('保育園');
    expect(b.weather.fetchedAt).toBe('2026-12-01T12:00:00.000Z');
    expect([b.weather.uvIndexMax, b.weather.sunset]).toEqual([2.5, '16:29']);
    expect(b.entries.map((e) => e.related)).toEqual([false, true]);
    expect(b.notices).toEqual([{ heading: 'お知らせ', content: 'n', sourceTitle: '12月の園だより' }]);
  });

  it('Gemini に送らなかった上限超えの項目は関連ありにする', () => {
    const entries = Array.from({ length: 32 }, (_, i) => entry(`e${i}`));
    const b = basisOf(context({ entries }), []);
    expect(b.entries.filter((e) => e.related)).toHaveLength(2);
    expect(b.entries[31]?.related).toBe(true);
  });
});
