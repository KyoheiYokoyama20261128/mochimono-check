import { describe, expect, it } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { AdviceTemplate, InvalidTemplateError, type AdviceSectionSpec } from './AdviceTemplate';

const spec = (o: Partial<AdviceSectionSpec> = {}): AdviceSectionSpec => ({
  id: 'note',
  label: 'ひとこと',
  instruction: '説明',
  maxLength: 100,
  ...o,
});

describe('AdviceTemplate', () => {
  it('既定のテンプレートは「ひとこと」1欄', () => {
    const t = AdviceTemplate.of(ADVICE_TEMPLATE);
    expect(t.sections.map((s) => [s.id, s.label])).toEqual([['note', 'ひとこと']]);
  });

  it('5欄まで', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => spec({ id }));
    expect(AdviceTemplate.of(five).sections).toHaveLength(5);
    expect(() => AdviceTemplate.of([...five, spec({ id: 'f' })])).toThrow(InvalidTemplateError);
    expect(() => AdviceTemplate.of([])).toThrow(InvalidTemplateError);
  });

  it.each([
    ['id が大文字', spec({ id: 'Note' })],
    ['id が長い', spec({ id: 'a'.repeat(21) })],
    ['見出しが空', spec({ label: ' ' })],
    ['見出しが長い', spec({ label: 'あ'.repeat(21) })],
    ['説明が空', spec({ instruction: '' })],
    ['説明が長い', spec({ instruction: 'あ'.repeat(201) })],
    ['最大文字数が小さい', spec({ maxLength: 9 })],
    ['最大文字数が大きい', spec({ maxLength: 121 })],
    ['最大文字数が整数でない', spec({ maxLength: 50.5 })],
  ])('%s は InvalidTemplateError', (_, s) => {
    expect(() => AdviceTemplate.of([s])).toThrow(InvalidTemplateError);
  });

  it('id の重複は不可', () => {
    expect(() => AdviceTemplate.of([spec(), spec()])).toThrow(InvalidTemplateError);
  });

  it('元の配列を書き換えても影響しない', () => {
    const src = [spec()];
    const t = AdviceTemplate.of(src);
    src[0]!.label = '変更';
    expect(t.sections[0]?.label).toBe('ひとこと');
  });
});
