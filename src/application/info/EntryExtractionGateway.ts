import type { ExtractResponsePayload } from '../../../contract/relay';
import type { YearMonthRange } from '../../domain/info/YearMonth';
import type { PreparedImage } from './ImagePreparer';

/** 読み取りに送るもの（text と images のどちらか一方） */
export interface ExtractionInput {
  title: string;
  period: YearMonthRange;
  text: string | null;
  images: PreparedImage[] | null;
}

/** 資料の読み取り（実装: GeminiEntryExtractionGateway。失敗は ExtractionError、中止は AbortError） */
export interface EntryExtractionGateway {
  extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractResponsePayload>;
}
