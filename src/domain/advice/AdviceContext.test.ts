import { describe, expect, it } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { AudienceKeywords } from '../info/AudienceKeywords';
import { AdviceTemplate } from './AdviceTemplate';
import { context, entry, forecast } from './testHelpers';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);

describe('AdviceContext.toExternalPayload', () => {
  it('外部に送る形（送る項目を変えたら設計書 design-advice.md も直す）', () => {
    const ctx = context({
      forecast: forecast({ weatherCode: 61, morning: { temp: 9, precipitation: 1.2, weatherCode: 61 }, evening: null }),
      entries: [entry('上履きを持ち帰ります', { heading: '持ち物', targets: ['さくら組'] })],
      notices: [entry('インフルエンザに注意', { heading: '保健' })],
      audience: AudienceKeywords.of(['さくら', '全体']),
    });
    expect(ctx.toExternalPayload(template)).toEqual({
      date: '2026-12-02',
      weekday: '水',
      dayLabel: 'tomorrow',
      listName: '保育園',
      isDayOff: false,
      template: [{ id: 'note', label: 'ひとこと', instruction: ADVICE_TEMPLATE[0]!.instruction, maxLength: 100 }],
      audienceKeywords: ['さくら', '全体'],
      weather: {
        summary: '雨',
        tempMax: 15,
        tempMin: 10,
        precipitationSum: 0,
        precipitationProbabilityMax: 10,
        windSpeedMax: 3,
        morning: { temp: 9, precipitation: 1.2, summary: '雨' },
        evening: null,
      },
      entries: [{ heading: '持ち物', targets: ['さくら組'], content: '上履きを持ち帰ります', sourceTitle: '12月の園だより' }],
      notices: [{ heading: '保健', content: 'インフルエンザに注意', sourceTitle: '12月の園だより' }],
    });
  });

  it('ID・作成者・日時を含まない', () => {
    const json = JSON.stringify(context({ entries: [entry('a')] }).toExternalPayload(template));
    expect(json).not.toMatch(/"id"\s*:\s*"[0-9a-f-]{36}"|createdBy|updatedBy|createdAt|updatedAt|fetchedAt/);
  });

  it('件数・文字数の上限で切る', () => {
    const entries = Array.from({ length: 35 }, (_, i) => entry(`e${i}`));
    const notices = Array.from({ length: 12 }, () => entry('あ'.repeat(400)));
    const p = context({ entries, notices }).toExternalPayload(template);
    expect(p.entries).toHaveLength(30);
    expect(p.notices).toHaveLength(10);
    expect([...p.notices[0]!.content]).toHaveLength(300);
  });
});
