import { parseExtractResponse, type ExtractRequestPayload, type ExtractResponsePayload } from '../../../contract/relay';
import type { EntryExtractionGateway, ExtractionInput } from '../../application/info/EntryExtractionGateway';
import { ExtractionError } from '../../application/info/importErrors';
import { RelayCallError, type RelayClient } from './RelayClient';

/** 読み取りの時間切れ（design-advice.md 1.3・Q-A53）。中継サーバーの 100秒より少し長く */
export const EXTRACT_TIMEOUT_MS = 105_000;

/** 送る形（年月は YYYY-MM） */
export function toExtractRequest(input: ExtractionInput): ExtractRequestPayload {
  return {
    title: input.title,
    period: { from: input.period.from.toString(), to: input.period.to.toString() },
    text: input.text,
    images: input.images === null ? null : input.images.map((i) => ({ mimeType: i.mimeType, data: i.data })),
  };
}

/** 中継サーバーの /v1/extract で資料を読み取る */
export class GeminiEntryExtractionGateway implements EntryExtractionGateway {
  constructor(
    private readonly client: RelayClient,
    private readonly timeoutMs = EXTRACT_TIMEOUT_MS,
  ) {}

  async extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractResponsePayload> {
    let raw: unknown;
    try {
      raw = await this.client.post('/v1/extract', toExtractRequest(input), this.timeoutMs, signal);
    } catch (e) {
      if (e instanceof RelayCallError) throw new ExtractionError(e.reason, { cause: e }, e.detail);
      throw e;
    }
    const parsed = parseExtractResponse(raw);
    if (parsed === null) throw new ExtractionError('unavailable');
    return parsed;
  }
}
