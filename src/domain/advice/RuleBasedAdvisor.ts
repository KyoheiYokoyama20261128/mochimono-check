import type { AdviceContext } from './AdviceContext';
import type { AdviceTemplate } from './AdviceTemplate';
import {
  CLOSING_SENTENCE,
  defaultWeatherSentence,
  evaluateRules,
  noRuleSentence,
  SECTION_GROUPS,
  type RuleGroup,
  type RuleSentence,
} from './adviceRules';
import type { AdvisorOutput, WeatherAdvisor } from './WeatherAdvisor';

/** 1欄に入れる文の最大数 */
const MAX_SENTENCES = 3;

const len = (s: string) => [...s].length;

/**
 * 1欄の文を組み立てる（design-advice.md 4章）。
 * 当てはまった文を優先度の小さい順に並べ、同じグループからは1文まで、maxLength を超えない範囲で最大3文。
 * 天気のルールが無ければ C0、情報・締めの文が入らなければ N0 を（入る長さなら）足す
 */
export function composeSection(ctx: AdviceContext, groups: readonly RuleGroup[], maxLength: number): string {
  if (groups.length === 0) return truncate(noRuleSentence(ctx), maxLength);
  const all = evaluateRules(ctx).filter((s) => groups.includes(s.group));
  const usesWeather = groups.includes('clothing') || groups.includes('rain');
  if (usesWeather && !all.some((s) => s.group === 'clothing' || s.group === 'rain') && groups.includes('clothing')) {
    all.push(defaultWeatherSentence(ctx));
  }
  // 優先度の順（同じ優先度は表の順）
  const sorted = all.map((s, i) => ({ s, i })).sort((a, b) => a.s.priority - b.s.priority || a.i - b.i);
  const chosen: RuleSentence[] = [];
  const usedGroups = new Set<RuleGroup>();
  let total = 0;
  for (const { s } of sorted) {
    if (chosen.length >= MAX_SENTENCES) break;
    if (usedGroups.has(s.group)) continue;
    if (total + len(s.text) > maxLength) continue;
    chosen.push(s);
    usedGroups.add(s.group);
    total += len(s.text);
  }
  if (
    groups.includes('note') &&
    !usedGroups.has('info') &&
    !usedGroups.has('note') &&
    chosen.length < MAX_SENTENCES &&
    total + len(CLOSING_SENTENCE.text) <= maxLength
  ) {
    chosen.push(CLOSING_SENTENCE);
  }
  if (chosen.length === 0) {
    // 1文も入らない（maxLength が短い）ときは一番大事な文を切って入れる
    const first = sorted[0]?.s.text ?? CLOSING_SENTENCE.text;
    return truncate(first, maxLength);
  }
  // 表示は大事な順のまま
  return chosen.map((s) => s.text).join('');
}

function truncate(text: string, maxLength: number): string {
  const chars = [...text];
  return chars.length <= maxLength ? text : chars.slice(0, maxLength).join('');
}

/** ルール判定のアドバイス（決定的。Gemini が使えないときに使う） */
export class RuleBasedAdvisor implements WeatherAdvisor {
  advise(context: AdviceContext, template: AdviceTemplate): Promise<AdvisorOutput> {
    return Promise.resolve(adviseByRules(context, template));
  }
}

/** 純粋関数版。リスト名との関連は判断できないので、すべての項目を関連ありとする */
export function adviseByRules(context: AdviceContext, template: AdviceTemplate): AdvisorOutput {
  const texts: Record<string, string> = {};
  for (const spec of template.sections) {
    texts[spec.id] = composeSection(context, SECTION_GROUPS[spec.id] ?? [], spec.maxLength);
  }
  return { texts, relatedEntryIndexes: context.externalEntries.map((_, i) => i) };
}
