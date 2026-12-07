import { parseItemsResponse, type ItemsRequestPayload, type SuggestedItemPayload } from '../../../contract/relay';
import {
  ItemSuggestionError,
  type ItemSuggestionGateway,
  type ItemSuggestionSource,
} from '../../application/info/ItemSuggestionService';
import { RelayCallError, type RelayClient } from './RelayClient';

/** 持ち物の候補の時間切れ（design-advice.md 1.3。中継サーバー側は 12秒） */
export const ITEMS_TIMEOUT_MS = 15_000;

/**
 * 送る形（design-advice.md 3.4a）。外に送る持ち物の候補の本文はここだけで作る。
 * 見出しと内容だけ（ID・資料の題名・日付・対象・作成者は、渡されても送らない）
 */
export function toItemsRequest(source: ItemSuggestionSource): ItemsRequestPayload {
  return { heading: source.heading, content: source.content };
}

/** 中継サーバーの /v1/items で、情報1件から持ち物の候補を出す（Q-A43） */
export class GeminiItemSuggestionGateway implements ItemSuggestionGateway {
  constructor(
    private readonly client: RelayClient,
    private readonly timeoutMs = ITEMS_TIMEOUT_MS,
  ) {}

  async suggest(source: ItemSuggestionSource, signal?: AbortSignal): Promise<SuggestedItemPayload[]> {
    let raw: unknown;
    try {
      raw = await this.client.post('/v1/items', toItemsRequest(source), this.timeoutMs, signal);
    } catch (e) {
      if (e instanceof RelayCallError) throw new ItemSuggestionError(e.reason === 'limit' ? 'limit' : 'unavailable', { cause: e }, e.detail);
      throw e;
    }
    const parsed = parseItemsResponse(raw);
    if (parsed === null) throw new ItemSuggestionError('unavailable', undefined, 'bad_response');
    return parsed.items;
  }
}
