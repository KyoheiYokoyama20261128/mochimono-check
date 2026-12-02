import type { AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import type { InfoEntry } from '../../domain/info/InfoEntry';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { AdviceInfo, AdviceInfoQuery } from '../advice/AdviceInfoQuery';

/** 登録情報からアドバイスの材料（対象日の情報・今月のお知らせ）を集める */
export class LibraryAdviceInfoQuery implements AdviceInfoQuery {
  constructor(private readonly repository: InfoRepository) {}

  async infoFor(date: LocalDate, audience: AudienceKeywords): Promise<AdviceInfo> {
    const library = await this.repository.load();
    const toAdvice = (e: InfoEntry) => toAdviceEntry(library, e);
    return {
      entries: library.entriesOn(date, audience).map(toAdvice),
      notices: library.noticesFor(date, audience).map(toAdvice),
    };
  }
}

function toAdviceEntry(library: InfoLibrary, e: InfoEntry): AdviceEntry {
  return { heading: e.heading, targets: [...e.targets], content: e.content, sourceTitle: library.source(e.sourceId)?.title ?? '' };
}
