import { DomainError } from '../checklist/errors';
import type { AdviceContext } from './AdviceContext';
import type { FallbackReason } from './Advice';
import type { AdviceTemplate } from './AdviceTemplate';

export interface AdvisorOutput {
  /** テンプレートの欄 id ごとの文 */
  texts: Record<string, string>;
  /** context.externalEntries のうち、リスト名に関連する項目の番号 */
  relatedEntryIndexes: number[];
}

/** アドバイスを作る（実装: RuleBasedAdvisor / GeminiAdvisor。design-advice.md 1.1） */
export interface WeatherAdvisor {
  /** 失敗したら AdvisorError を投げる（理由つき） */
  advise(context: AdviceContext, template: AdviceTemplate): Promise<AdvisorOutput>;
}

export class AdvisorError extends DomainError {
  constructor(readonly reason: FallbackReason, message = `アドバイスを作れませんでした（${reason}）`) {
    super(message);
  }
}
