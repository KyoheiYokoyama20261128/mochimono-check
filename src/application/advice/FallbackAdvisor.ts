import { isValidAdviceTexts, type AdviceSource, type FallbackReason } from '../../domain/advice/Advice';
import type { AdviceContext } from '../../domain/advice/AdviceContext';
import type { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { AdvisorError, type AdvisorOutput, type WeatherAdvisor } from '../../domain/advice/WeatherAdvisor';

export interface FallbackAdvisorResult {
  output: AdvisorOutput;
  source: AdviceSource;
  /** 主（Gemini）を使おうとして失敗した理由。使わなかったとき・成功したときは null */
  fallbackReason: FallbackReason | null;
}

/**
 * 主（Gemini）が失敗したら副（ルール判定）の結果を返す（design-advice.md 1.2）。
 * 主が無い（中継サーバーの無いビルド）・useAi が false → 副（理由なし）。
 * AdvisorError → その理由、その他の例外 → unavailable、欄の足りない・長すぎる応答 → invalid
 */
export class FallbackAdvisor {
  constructor(
    private readonly primary: WeatherAdvisor | null,
    private readonly fallback: WeatherAdvisor,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  get hasPrimary(): boolean {
    return this.primary !== null;
  }

  async advise(context: AdviceContext, template: AdviceTemplate, useAi: boolean): Promise<FallbackAdvisorResult> {
    if (this.primary === null || !useAi) return this.byFallback(context, template, null);
    let reason: FallbackReason;
    try {
      const output = await this.primary.advise(context, template);
      if (isValidAdviceTexts(template, output.texts)) return { output, source: 'gemini', fallbackReason: null };
      reason = 'invalid';
    } catch (e) {
      reason = e instanceof AdvisorError ? e.reason : 'unavailable';
      // 中身（登録情報）はログに出さない。理由だけ
      this.logger.warn(`[mochimono-check] AI のアドバイスを使えないためルールで作ります（${reason}）`);
    }
    return this.byFallback(context, template, reason);
  }

  private async byFallback(context: AdviceContext, template: AdviceTemplate, reason: FallbackReason | null) {
    const output = await this.fallback.advise(context, template);
    return { output, source: 'rule' as const, fallbackReason: reason };
  }
}
