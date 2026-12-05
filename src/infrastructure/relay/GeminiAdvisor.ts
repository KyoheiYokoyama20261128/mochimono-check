import { parseAdviceResponse } from '../../../contract/relay';
import { ADVICE_AI_TIMEOUT_SECONDS } from '../../config/adviceDefaults';
import type { AdviceContext } from '../../domain/advice/AdviceContext';
import type { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { AdvisorError, type AdvisorOutput, type WeatherAdvisor } from '../../domain/advice/WeatherAdvisor';
import { RelayCallError, type RelayClient } from './RelayClient';

/** アドバイスの時間切れ（design-advice.md 1.3） */
export const ADVICE_TIMEOUT_MS = ADVICE_AI_TIMEOUT_SECONDS * 1000;

/**
 * 中継サーバーの /v1/advice でアドバイスを作る。送る内容は AdviceContext.toExternalPayload だけが作る。
 * 失敗は AdvisorError（429→limit、400・不正な応答→invalid、その他→unavailable）。FallbackAdvisor がルールに戻す
 */
export class GeminiAdvisor implements WeatherAdvisor {
  constructor(
    private readonly client: RelayClient,
    private readonly timeoutMs = ADVICE_TIMEOUT_MS,
  ) {}

  async advise(context: AdviceContext, template: AdviceTemplate): Promise<AdvisorOutput> {
    const payload = context.toExternalPayload(template);
    let raw: unknown;
    try {
      raw = await this.client.post('/v1/advice', payload, this.timeoutMs);
    } catch (e) {
      if (e instanceof RelayCallError) {
        throw new AdvisorError(e.reason === 'limit' ? 'limit' : e.reason === 'invalid' ? 'invalid' : 'unavailable');
      }
      throw new AdvisorError('unavailable');
    }
    const parsed = parseAdviceResponse(raw, payload.template, payload.entries.length);
    if (parsed === null) throw new AdvisorError('invalid');
    return { texts: parsed.sections, relatedEntryIndexes: parsed.relatedEntries };
  }
}
