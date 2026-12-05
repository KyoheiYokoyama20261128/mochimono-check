import type { LocalDate } from '../shared/LocalDate';
import type { AudienceKeywords } from './AudienceKeywords';
import type { InfoEntry } from './InfoEntry';
import type { InfoSource } from './InfoSource';
import type { InfoSourceEntry } from './InfoSourceEntry';
import { YearMonth } from './YearMonth';

/** 対象期間の終わりがこの月数より前の資料は古いとみなして消す（design-advice.md 2.2） */
export const INFO_RETENTION_MONTHS = 13;

/** 重複を見分けるための正規化（NFKC・空白と記号の除去・小文字化） */
function dedupKey(e: InfoEntry): string {
  const norm = (s: string) => s.normalize('NFKC').replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
  return `${e.date?.toString() ?? e.month?.toString() ?? '-'}|${norm(e.heading)}|${norm(e.content)}`;
}

/**
 * 世帯（またはこの端末）の全資料と項目（集約ルート・読み取り用。design-advice.md 1.1）。
 * 絞り込み・重複のまとめ・並び・期間の業務ルールはここに書く
 */
export class InfoLibrary {
  private readonly byId: ReadonlyMap<string, InfoSourceEntry>;

  private constructor(readonly items: readonly InfoSourceEntry[]) {
    this.byId = new Map(items.map((x) => [x.id, x]));
    Object.freeze(this);
  }

  static of(items: readonly InfoSourceEntry[]): InfoLibrary {
    const unique = new Map<string, InfoSourceEntry>();
    for (const x of items) unique.set(x.id, x);
    return new InfoLibrary(Object.freeze([...unique.values()]));
  }

  static empty(): InfoLibrary {
    return new InfoLibrary([]);
  }

  /** 同じ id の資料を置き換え、無ければ足す */
  withEntry(entry: InfoSourceEntry): InfoLibrary {
    return InfoLibrary.of([...this.items.filter((x) => x.id !== entry.id), entry]);
  }

  withoutSource(sourceId: string): InfoLibrary {
    return InfoLibrary.of(this.items.filter((x) => x.id !== sourceId));
  }

  /** 対象期間の終わりが today の月の 13か月より前の資料を除く */
  withoutExpired(today: LocalDate): InfoLibrary {
    const oldest = YearMonth.fromDate(today).plusMonths(-INFO_RETENTION_MONTHS);
    return InfoLibrary.of(this.items.filter((x) => x.source.period.to.compareTo(oldest) >= 0));
  }

  get isEmpty(): boolean {
    return this.items.length === 0;
  }

  find(sourceId: string): InfoSourceEntry | null {
    return this.byId.get(sourceId) ?? null;
  }

  source(sourceId: string): InfoSource | null {
    return this.byId.get(sourceId)?.source ?? null;
  }

  /** 資料の一覧（対象期間の新しい順 → 更新の新しい順） */
  sources(): InfoSource[] {
    return this.items
      .map((x) => x.source)
      .sort(
        (a, b) =>
          b.period.to.compareTo(a.period.to) ||
          b.period.from.compareTo(a.period.from) ||
          b.updatedAt.getTime() - a.updatedAt.getTime() ||
          compareText(a.id, b.id),
      );
  }

  /** 資料の項目（日付順、日付なしは最後。同じ日・日付なしは資料の順） */
  entriesOf(sourceId: string): InfoEntry[] {
    const item = this.byId.get(sourceId);
    if (item === undefined) return [];
    return [...item.entries].sort((a, b) => {
      if (a.date === null || b.date === null) {
        if (a.date !== b.date) return a.date === null ? 1 : -1;
      } else {
        const c = a.date.compareTo(b.date);
        if (c !== 0) return c;
      }
      return a.position - b.position;
    });
  }

  /**
   * その日の情報。自分向けの語で絞り込み、重複をまとめる。
   * 並びは 資料の対象期間の短い順 → 資料の新しい順 → 資料の中の順
   */
  entriesOn(date: LocalDate, audience: AudienceKeywords, usesSource: SourceFilter = ALL_SOURCES): InfoEntry[] {
    return this.collect((e) => e.date !== null && e.date.equals(date), audience, usesSource);
  }

  /**
   * この先の情報（Q-A41）。日付が from〜to（両端を含む）の項目を entriesOn と同じく絞り込み、重複をまとめる。
   * 並びは日付順、同じ日は entriesOn と同じ並び
   */
  entriesBetween(
    from: LocalDate,
    to: LocalDate,
    audience: AudienceKeywords,
    usesSource: SourceFilter = ALL_SOURCES,
  ): InfoEntry[] {
    const inRange = (e: InfoEntry) => e.date !== null && e.date.compareTo(from) >= 0 && e.date.compareTo(to) <= 0;
    // collect は資料の順。日付で安定に並べ直すと、同じ日は資料の順のまま（日付は inRange で必ずある）
    return this.collect(inRange, audience, usesSource).sort((a, b) => (a.date && b.date ? a.date.compareTo(b.date) : 0));
  }

  /**
   * 今月のお知らせ。日付のない項目のうち、月が date の月のもの、
   * または月の指定が無く資料の対象期間が date を含むもの
   */
  noticesFor(date: LocalDate, audience: AudienceKeywords, usesSource: SourceFilter = ALL_SOURCES): InfoEntry[] {
    const ym = YearMonth.fromDate(date);
    return this.collect((e, s) => e.date === null && (e.month === null ? s.period.contains(date) : e.month.equals(ym)), audience, usesSource);
  }

  private collect(match: (e: InfoEntry, s: InfoSource) => boolean, audience: AudienceKeywords, usesSource: SourceFilter): InfoEntry[] {
    // 使わない資料（リストごとの設定）は、重複のまとめより先に外す
    const ordered = this.items.filter((item) => usesSource(item.source.id)).sort(
      (a, b) =>
        a.source.period.months - b.source.period.months ||
        b.source.updatedAt.getTime() - a.source.updatedAt.getTime() ||
        compareText(a.id, b.id),
    );
    // 重複は更新の新しい資料の方を残す
    const newestFirst = [...ordered].sort((a, b) => b.source.updatedAt.getTime() - a.source.updatedAt.getTime());
    const keep = new Map<string, string>();
    for (const item of newestFirst) {
      for (const e of item.entries) {
        if (!match(e, item.source) || !audience.isTargetOf(e.targets)) continue;
        const key = dedupKey(e);
        if (!keep.has(key)) keep.set(key, e.id);
      }
    }
    const kept = new Set(keep.values());
    return ordered.flatMap((item) => item.entries.filter((e) => kept.has(e.id)));
  }
}

/** 使う資料か（リストごとの設定。design-advice.md 1.1 Q-A29） */
export type SourceFilter = (sourceId: string) => boolean;
const ALL_SOURCES: SourceFilter = () => true;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
