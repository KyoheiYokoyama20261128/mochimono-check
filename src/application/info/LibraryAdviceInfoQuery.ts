import type { AdviceEntry } from '../../domain/advice/AdviceContext';
import type { InfoEntry } from '../../domain/info/InfoEntry';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { AdviceInfo, AdviceInfoFilter, AdviceInfoQuery, UpcomingEntry } from '../advice/AdviceInfoQuery';

/** 登録情報からアドバイスの材料（対象日の情報・今月のお知らせ）と、この先の情報を集める */
export class LibraryAdviceInfoQuery implements AdviceInfoQuery {
  constructor(private readonly repository: InfoRepository) {}

  async infoFor(date: LocalDate, { audience, usesSource }: AdviceInfoFilter): Promise<AdviceInfo> {
    const library = await this.repository.load();
    const toAdvice = (e: InfoEntry) => toAdviceEntry(library, e);
    return {
      entries: library.entriesOn(date, audience, usesSource).map(toAdvice),
      notices: library.noticesFor(date, audience, usesSource).map(toAdvice),
    };
  }

  async upcomingFor(from: LocalDate, to: LocalDate, { audience, usesSource }: AdviceInfoFilter): Promise<UpcomingEntry[]> {
    const library = await this.repository.load();
    return library
      .entriesBetween(from, to, audience, usesSource)
      .flatMap((e) => (e.date === null ? [] : [{ ...toAdviceEntry(library, e), date: e.date }]));
  }
}

function toAdviceEntry(library: InfoLibrary, e: InfoEntry): AdviceEntry {
  return { heading: e.heading, targets: [...e.targets], content: e.content, sourceTitle: library.source(e.sourceId)?.title ?? '' };
}
