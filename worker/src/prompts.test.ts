import { describe, expect, it } from 'vitest';
import { adviceResponseSchema, adviceSystemInstruction, extractSystemInstruction } from './prompts';

describe('prompts', () => {
  it('アドバイスの指示は今日／明日とリスト名を入れる', () => {
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'tomorrow' })).toContain('明日の準備');
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'today' })).toContain('今日の準備');
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'afterDayOff' })).toContain('お休み明けの日の準備');
    expect(adviceSystemInstruction({ listName: 'スイミング', dayLabel: 'today' })).toContain('「スイミング」');
  });

  it('responseSchema はテンプレートの欄から組み立てる', () => {
    const schema = adviceResponseSchema([
      { id: 'note', label: 'ひとこと', instruction: 'x', maxLength: 100 },
      { id: 'clothing', label: '服装', instruction: 'y', maxLength: 40 },
    ]) as { properties: { sections: { properties: Record<string, unknown>; required: string[] } } };
    expect(Object.keys(schema.properties.sections.properties)).toEqual(['note', 'clothing']);
    expect(schema.properties.sections.required).toEqual(['note', 'clothing']);
  });

  it('読み取りの指示は題名と対象期間を入れ、年を書かせない', () => {
    const text = extractSystemInstruction({ title: '', period: { from: '2026-04', to: '2027-03' } });
    expect(text).toContain('題名なし、対象期間 2026年4月〜2027年3月');
    expect(text).toContain('年は書かないで');
    expect(text).not.toContain('画像で確かめて');
    const both = extractSystemInstruction({ title: '', period: { from: '2026-04', to: '2027-03' }, text: 'a', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] });
    expect(both).toContain('画像で確かめて');
  });
});
