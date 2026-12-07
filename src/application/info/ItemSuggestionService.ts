import { normalizeItemSuggestions, type ItemSuggestion } from '../../domain/checklist/itemSuggestions';
import { UserFacingError } from '../errors';

/** 候補を出す元の情報1件（見出し・内容だけ。design-advice.md 3.4a） */
export interface ItemSuggestionSource {
  heading: string;
  content: string;
}

/**
 * 情報1件から持ち物の候補を出す（実装: GeminiItemSuggestionGateway。design-advice.md 1.2・Q-A43）。
 * 返すのは AI の答えそのまま（そろえるのは ItemSuggestionService）。失敗は ItemSuggestionError、中止は AbortError
 */
export interface ItemSuggestionGateway {
  suggest(source: ItemSuggestionSource, signal?: AbortSignal): Promise<readonly { name: string; quantity: number }[]>;
}

export type ItemSuggestionFailure = 'limit' | 'unavailable';

/** 候補を出せなかった。画面は理由を小さく出し、今までどおりの下書きで追加できるようにする（design-advice.md 5.2） */
export class ItemSuggestionError extends UserFacingError {
  constructor(
    readonly reason: ItemSuggestionFailure,
    options?: { cause?: unknown },
    /** 原因の短い印（gemini_503・timeout など） */
    readonly detail: string | null = null,
  ) {
    super(
      reason === 'limit'
        ? '今日は AI で持ち物を探せる回数を使い切りました'
        : `AI で持ち物を探せませんでした${detail === null ? '' : `（原因: ${detail}）`}`,
      options,
    );
  }
}

/** 覚えておく答えの数 */
export const ITEM_SUGGESTION_CACHE_SIZE = 30;

/**
 * 「持ち物に追加」の候補（design-advice.md 1.2・Q-A43）。gateway を呼んで、ドメインの normalizeItemSuggestions でそろえるだけ。
 * 同じ見出し・内容の答えはメモリに覚えて（直近 ITEM_SUGGESTION_CACHE_SIZE 件）、2回目からは gateway を呼ばない。失敗は覚えない。
 * gateway が null（中継サーバーの無いビルド）なら available が false
 */
export class ItemSuggestionService {
  private readonly cache = new Map<string, readonly ItemSuggestion[]>();

  constructor(
    private readonly gateway: ItemSuggestionGateway | null,
    private readonly cacheSize = ITEM_SUGGESTION_CACHE_SIZE,
  ) {}

  get available(): boolean {
    return this.gateway !== null;
  }

  async suggest(source: ItemSuggestionSource, signal?: AbortSignal): Promise<readonly ItemSuggestion[]> {
    if (this.gateway === null) throw new ItemSuggestionError('unavailable');
    const key = `${source.heading}\n${source.content}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      // 最近使ったものを後ろへ（古いものから捨てる）
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const suggestions = normalizeItemSuggestions(await this.gateway.suggest(source, signal));
    this.cache.set(key, suggestions);
    while (this.cache.size > this.cacheSize) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return suggestions;
  }
}
