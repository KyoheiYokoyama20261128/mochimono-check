import { isRainy } from '../weather/weatherCode';
import type { AdviceContext } from './AdviceContext';
import { dayLabelText } from './targetDate';

/** ルールの閾値（design-advice.md 4章） */
export const RULE_THRESHOLDS = {
  veryColdMin: 3,
  coldMin: 8,
  hotMax: 30,
  warmMax: 25,
  tempRange: 10,
  windyMax: 10,
  periodRainMm: 0.5,
  rainProbability: 50,
  rainSumMm: 1,
} as const;

/** 同じグループからは1文まで */
export type RuleGroup = 'clothing' | 'rain' | 'info' | 'note';

export interface RuleSentence {
  id: string;
  group: RuleGroup;
  /** 小さいほど大事 */
  priority: number;
  text: string;
}

/** どの欄 id にどのグループのルールを使えるか（既定の「ひとこと」はすべて） */
export const SECTION_GROUPS: Readonly<Record<string, readonly RuleGroup[]>> = {
  note: ['clothing', 'rain', 'info', 'note'],
  clothing: ['clothing'],
  belongings: ['rain', 'info'],
};

const r = (n: number) => Math.round(n);

/** 当てはまったルールの文を、表の順に返す（C0・N0 は含まない。組み立てで補う） */
export function evaluateRules(ctx: AdviceContext): RuleSentence[] {
  const f = ctx.forecast;
  const T = RULE_THRESHOLDS;
  const out: RuleSentence[] = [];
  const kind = f.weather;
  const day = dayLabelText(ctx.dayLabel);

  // 4.1 服装
  if (kind === 'snow') out.push({ id: 'C1', group: 'clothing', priority: 1, text: '雪の予報です。防寒着と手袋で暖かくしてください。' });
  if (f.tempMin <= T.veryColdMin) {
    out.push({ id: 'C2', group: 'clothing', priority: 2, text: `朝はとても冷えます（最低${r(f.tempMin)}℃）。厚手の上着と手袋を。` });
  } else if (f.tempMin <= T.coldMin) {
    out.push({ id: 'C3', group: 'clothing', priority: 3, text: `朝は冷えます（最低${r(f.tempMin)}℃）。上着を着せてください。` });
  }
  if (f.tempMax >= T.hotMax) {
    out.push({ id: 'C4', group: 'clothing', priority: 2, text: `暑くなります（最高${r(f.tempMax)}℃）。涼しい服で。` });
  } else if (f.tempMax >= T.warmMax) {
    out.push({ id: 'C5', group: 'clothing', priority: 3, text: `汗ばむ陽気です（最高${r(f.tempMax)}℃）。半袖が良さそうです。` });
  }
  if (f.tempMax - f.tempMin >= T.tempRange) {
    out.push({ id: 'C6', group: 'clothing', priority: 4, text: '寒暖差が大きい日です。脱ぎ着しやすい服を。' });
  }
  if (f.windSpeedMax >= T.windyMax) {
    out.push({ id: 'C7', group: 'clothing', priority: 5, text: '風が強い予報です。体感はより寒く感じます。' });
  }

  // 4.2 雨具
  const morningRain = (f.morning?.precipitation ?? 0) >= T.periodRainMm;
  const eveningRain = (f.evening?.precipitation ?? 0) >= T.periodRainMm;
  const b1 = morningRain || eveningRain || isRainy(kind);
  if (b1) {
    const when = morningRain ? '朝から' : eveningRain ? '夕方から' : '';
    out.push({ id: 'B1', group: 'rain', priority: 1, text: `${when}雨の予報です。レインコートと長靴を。` });
  } else if (
    (f.precipitationProbabilityMax !== null && f.precipitationProbabilityMax >= T.rainProbability) ||
    f.precipitationSum >= T.rainSumMm
  ) {
    out.push({ id: 'B2', group: 'rain', priority: 2, text: '雨が降るかもしれません。念のため雨具を。' });
  }
  if (kind === 'snow') out.push({ id: 'B3', group: 'rain', priority: 1, text: '長靴と、濡れたときの着替えを多めに。' });

  // 4.3 明日の情報
  if (ctx.entries.length > 0) {
    out.push({
      id: 'I1',
      group: 'info',
      priority: 2,
      text: `${day}の情報が${ctx.entries.length}件あります。下の一覧をご確認ください。`,
    });
  } else if (ctx.notices.length > 0) {
    out.push({ id: 'I2', group: 'info', priority: 6, text: '今月のお知らせもご確認ください。' });
  }

  // 4.4 ひとこと
  if (kind === 'thunder') out.push({ id: 'N1', group: 'note', priority: 1, text: '雷の予報です。お迎え時の空模様にご注意を。' });
  if (ctx.isDayOff) out.push({ id: 'N2', group: 'note', priority: 2, text: `${day}はお休みの日です。ゆっくり過ごしてください。` });
  return out;
}

/** 天気のルールが何も当てはまらないときの文 */
export function defaultWeatherSentence(ctx: AdviceContext): RuleSentence {
  const f = ctx.forecast;
  return {
    id: 'C0',
    group: 'clothing',
    priority: 9,
    text: `最高${r(f.tempMax)}℃・最低${r(f.tempMin)}℃で、雨の心配はなさそうです。`,
  };
}

export const CLOSING_SENTENCE: RuleSentence = { id: 'N0', group: 'note', priority: 9, text: '準備ばっちりです。いってらっしゃい！' };

/** 使えるルールの無い欄の文 */
export function noRuleSentence(ctx: AdviceContext): string {
  return `下の「${dayLabelText(ctx.dayLabel)}の情報」をご確認ください。`;
}
