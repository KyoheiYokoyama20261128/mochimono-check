import { describe, expect, it } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { AdviceTemplate } from './AdviceTemplate';
import { evaluateRules } from './adviceRules';
import { adviseByRules, composeSection } from './RuleBasedAdvisor';
import { context, entry, forecast } from './testHelpers';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);
const NOTE = ['clothing', 'rain', 'info', 'note'] as const;
const ids = (ctx: ReturnType<typeof context>) => evaluateRules(ctx).map((r) => r.id);

describe('evaluateRules（4章の閾値）', () => {
  it.each([
    [3, 'C2'],
    [3.1, 'C3'],
    [8, 'C3'],
  ])('最低 %s℃ → %s', (tempMin, id) => {
    expect(ids(context({ forecast: forecast({ tempMin, tempMax: tempMin + 5 }) }))).toContain(id);
  });

  it('最低 8.1℃ は寒さのルールなし', () => {
    const r = ids(context({ forecast: forecast({ tempMin: 8.1, tempMax: 15 }) }));
    expect(r).not.toContain('C2');
    expect(r).not.toContain('C3');
  });

  it.each([
    [30, 'C4'],
    [29.9, 'C5'],
    [25, 'C5'],
  ])('最高 %s℃ → %s', (tempMax, id) => {
    expect(ids(context({ forecast: forecast({ tempMax, tempMin: 20 }) }))).toContain(id);
  });

  it('寒暖差 10℃ 以上で C6、風 10m/s 以上で C7', () => {
    const r = ids(context({ forecast: forecast({ tempMax: 20, tempMin: 10, windSpeedMax: 10 }) }));
    expect(r).toContain('C6');
    expect(r).toContain('C7');
  });

  it('雪は C1 と B3', () => {
    const r = ids(context({ forecast: forecast({ weatherCode: 71, tempMin: 0, tempMax: 2 }) }));
    expect(r).toEqual(expect.arrayContaining(['C1', 'B3']));
  });

  it('時間帯の降水だけで B1（朝から／夕方から）', () => {
    const morning = evaluateRules(context({ forecast: forecast({ morning: { temp: 10, precipitation: 0.5, weatherCode: 3 } }) }));
    expect(morning.find((x) => x.id === 'B1')?.text).toMatch(/^朝から雨/);
    const evening = evaluateRules(context({ forecast: forecast({ evening: { temp: 10, precipitation: 1, weatherCode: 3 } }) }));
    expect(evening.find((x) => x.id === 'B1')?.text).toMatch(/^夕方から雨/);
  });

  it('日の天気が雨なら B1', () => {
    expect(ids(context({ forecast: forecast({ weatherCode: 61 }) }))).toContain('B1');
  });

  it('確率だけ・合計だけで B2。確率が null なら確率のルールを飛ばす', () => {
    expect(ids(context({ forecast: forecast({ precipitationProbabilityMax: 50 }) }))).toContain('B2');
    expect(ids(context({ forecast: forecast({ precipitationProbabilityMax: null, precipitationSum: 1 }) }))).toContain('B2');
    expect(ids(context({ forecast: forecast({ precipitationProbabilityMax: null, precipitationSum: 0.9 }) }))).not.toContain('B2');
  });

  it('情報の件数で I1、情報なし・お知らせありで I2', () => {
    expect(ids(context({ entries: [entry('a')] }))).toContain('I1');
    expect(ids(context({ notices: [entry('b')] }))).toContain('I2');
  });

  it('雷雨で N1、お休みの日で N2', () => {
    expect(ids(context({ forecast: forecast({ weatherCode: 95 }) }))).toContain('N1');
    expect(ids(context({ isDayOff: true }))).toContain('N2');
  });

  it('水筒・帽子など登録情報に無い持ち物は出さない（Q-A14）', () => {
    const text = evaluateRules(context({ forecast: forecast({ tempMax: 33, tempMin: 25 }) }))
      .map((x) => x.text)
      .join('');
    expect(text).not.toMatch(/水筒|帽子/);
  });
});

describe('composeSection（ひとことの組み立て）', () => {
  it('何も当てはまらなければ C0 と N0', () => {
    expect(composeSection(context(), NOTE, 100)).toBe('最高15℃・最低10℃で、雨の心配はなさそうです。準備ばっちりです。いってらっしゃい！');
  });

  it('優先度の順・同じグループから1文まで・最大3文', () => {
    const ctx = context({
      forecast: forecast({ tempMin: 2, tempMax: 13, evening: { temp: 8, precipitation: 2, weatherCode: 61 } }),
      entries: [entry('上履きを持ち帰ります'), entry('給食')],
    });
    const text = composeSection(ctx, NOTE, 200);
    expect(text).toBe(
      '夕方から雨の予報です。レインコートと長靴を。朝はとても冷えます（最低2℃）。厚手の上着と手袋を。明日の情報が2件あります。下の一覧をご確認ください。',
    );
  });

  it('maxLength を超えない', () => {
    const ctx = context({
      forecast: forecast({ tempMin: 2, tempMax: 13, evening: { temp: 8, precipitation: 2, weatherCode: 61 } }),
      entries: [entry('a')],
    });
    for (const max of [10, 30, 60, 100]) {
      expect([...composeSection(ctx, NOTE, max)].length).toBeLessThanOrEqual(max);
    }
  });

  it('今日のアドバイスは「今日の情報」', () => {
    expect(composeSection(context({ dayLabel: 'today', entries: [entry('a')] }), NOTE, 100)).toContain('今日の情報が1件');
  });

  it('お休みの日', () => {
    expect(composeSection(context({ isDayOff: true }), NOTE, 100)).toContain('明日はお休みの日です');
  });

  it('使えるルールの無い欄', () => {
    expect(composeSection(context(), [], 60)).toBe('下の「明日の情報」をご確認ください。');
  });
});

describe('adviseByRules', () => {
  it('テンプレートの欄ごとに文を作り、すべての項目を関連ありとする', () => {
    const out = adviseByRules(context({ entries: [entry('a'), entry('b')] }), template);
    expect(Object.keys(out.texts)).toEqual(['note']);
    expect(out.relatedEntryIndexes).toEqual([0, 1]);
  });

  it('独自の欄を足したテンプレートでも作れる', () => {
    const t = AdviceTemplate.of([
      ...ADVICE_TEMPLATE,
      { id: 'extra', label: 'その他', instruction: '自由に', maxLength: 40 },
      { id: 'clothing', label: '服装', instruction: '服装', maxLength: 40 },
    ]);
    const out = adviseByRules(context({ forecast: forecast({ tempMin: 2 }) }), t);
    expect(out.texts.extra).toBe('下の「明日の情報」をご確認ください。');
    expect(out.texts.clothing).toContain('朝はとても冷えます');
  });

  it('同じ入力なら同じ出力', () => {
    const ctx = context({ forecast: forecast({ weatherCode: 63 }), entries: [entry('a')] });
    expect(adviseByRules(ctx, template)).toEqual(adviseByRules(ctx, template));
  });
});
