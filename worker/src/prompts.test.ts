import { describe, expect, it } from 'vitest';
import { adviceResponseSchema, adviceSystemInstruction, extractSystemInstruction } from './prompts';

describe('prompts', () => {
  it('アドバイスの指示は今日／明日とリスト名を入れる', () => {
    const day = { date: '2026-12-07', weekday: '月' };
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'tomorrow', ...day })).toContain('明日の準備');
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'today', ...day })).toContain('今日の準備');
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'afterDayOff', ...day })).toContain('お休み明けの日の準備');
    expect(adviceSystemInstruction({ listName: 'スイミング', dayLabel: 'today', ...day })).toContain('「スイミング」');
  });

  it('対象日の呼び方: お休み明けは曜日で呼び、「本日」「今日」「明日」を使わせない', () => {
    const afterDayOff = adviceSystemInstruction({ listName: '保育園', dayLabel: 'afterDayOff', date: '2026-12-07', weekday: '月' });
    expect(afterDayOff).toContain('12月7日（月）');
    expect(afterDayOff).toContain('「月曜日は」');
    expect(afterDayOff).toContain('「本日」「今日」「明日」は使わないでください');
    const tomorrow = adviceSystemInstruction({ listName: '保育園', dayLabel: 'tomorrow', date: '2026-12-08', weekday: '火' });
    expect(tomorrow).toContain('「明日は」');
    expect(tomorrow).toContain('「本日」「今日」は使わないでください');
    expect(adviceSystemInstruction({ listName: '保育園', dayLabel: 'today', date: '2026-12-08', weekday: '火' })).toContain('「今日は」');
  });

  it('今月のお知らせを対象日の予定として書かせず、天気予報と食い違う文を書かせない', () => {
    const text = adviceSystemInstruction({ listName: '保育園', dayLabel: 'tomorrow', date: '2026-12-07', weekday: '月' });
    expect(text).toContain('notices は月全体の目標やお知らせで、対象日の予定ではありません');
    expect(text).toContain('天気予報と食い違うことは書かないでください');
    expect(text).toContain('文と文の内容が矛盾しないように');
    expect(text).toContain('1文で終えてください');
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
