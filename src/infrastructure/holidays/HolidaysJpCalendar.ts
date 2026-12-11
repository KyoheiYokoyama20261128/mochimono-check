import type { HolidayCalendar } from '../../application/advice/HolidayCalendar';
import type { Clock } from '../../domain/shared/Clock';
import { HolidayTable } from '../../domain/shared/japaneseHolidays';
import { LocalDate } from '../../domain/shared/LocalDate';

/** holidays-jp の祝日の一覧（前年〜翌年。キー不要・CORS 可。design-advice.md Q-A44） */
export const HOLIDAYS_JP_ENDPOINT = 'https://holidays-jp.github.io/api/v1/date.json';

/** 端末に置くキャッシュのキー。ただのキャッシュなので、形が違えば捨てて取り直す（migrations は持たない） */
export const HOLIDAYS_JP_CACHE_KEY = 'mochimono-check:holidays-jp:v1';

/** キャッシュを新しいとみなす時間（これより古ければ取り直す） */
export const HOLIDAYS_JP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type HolidayStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface CacheDto {
  schemaVersion: 1;
  fetchedAt: string;
  dates: string[];
}

export interface HolidaysJpCalendarOptions {
  clock: Clock;
  storage: HolidayStorageLike | null;
  /** 既定は globalThis.fetch（テストでは偽物を渡す） */
  fetch?: typeof fetch;
  /** 既定 5000ms */
  timeoutMs?: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDates(dates: readonly string[]): LocalDate[] | null {
  try {
    return dates.map((d) => {
      if (!DATE.test(d)) throw new Error(d);
      return LocalDate.parse(d);
    });
  } catch {
    return null;
  }
}

/** holidays-jp の応答（{"2026-01-01":"元日", ...}）→ 日付の並び。不正・空なら null */
export function parseHolidaysJp(json: unknown): string[] | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const entries = Object.entries(json as Record<string, unknown>);
  if (entries.length === 0 || !entries.every(([k, v]) => DATE.test(k) && typeof v === 'string')) return null;
  const dates = entries.map(([k]) => k).sort();
  return parseDates(dates) === null ? null : dates;
}

/**
 * holidays-jp から祝日の一覧を取る（Q-A44）。24時間以内のキャッシュがあれば取りに行かない。
 * 取れない・不正なら古いキャッシュ、それも無ければ null（祝日は計算で判定する）。例外は投げない
 */
export class HolidaysJpCalendar implements HolidayCalendar {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private memo: { fetchedAtMs: number; table: HolidayTable } | null = null;
  private inflight: Promise<HolidayTable | null> | null = null;

  constructor(private readonly options: HolidaysJpCalendarOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  load(): Promise<HolidayTable | null> {
    const cached = this.memo ?? this.readCache();
    if (cached !== null && this.isFresh(cached.fetchedAtMs)) return Promise.resolve(cached.table);
    // 同時に呼ばれても取りに行くのは1回
    this.inflight ??= this.fetchTable()
      .then((t) => t ?? cached?.table ?? null)
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  private isFresh(fetchedAtMs: number): boolean {
    const age = this.options.clock.now().getTime() - fetchedAtMs;
    return age >= 0 && age < HOLIDAYS_JP_MAX_AGE_MS;
  }

  private async fetchTable(): Promise<HolidayTable | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(HOLIDAYS_JP_ENDPOINT, { signal: controller.signal });
      if (!res.ok) return null;
      const dates = parseHolidaysJp(await res.json());
      if (dates === null) return null;
      const now = this.options.clock.now();
      const table = HolidayTable.of(parseDates(dates) ?? []);
      this.memo = { fetchedAtMs: now.getTime(), table };
      this.writeCache({ schemaVersion: 1, fetchedAt: now.toISOString(), dates });
      return table;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private readCache(): { fetchedAtMs: number; table: HolidayTable } | null {
    try {
      const raw = this.options.storage?.getItem(HOLIDAYS_JP_CACHE_KEY);
      if (raw === null || raw === undefined) return null;
      const o = JSON.parse(raw) as Partial<CacheDto>;
      if (o.schemaVersion !== 1 || typeof o.fetchedAt !== 'string' || !Array.isArray(o.dates)) return null;
      const fetchedAtMs = Date.parse(o.fetchedAt);
      if (Number.isNaN(fetchedAtMs) || !o.dates.every((d) => typeof d === 'string')) return null;
      const dates = parseDates(o.dates);
      if (dates === null || dates.length === 0) return null;
      this.memo = { fetchedAtMs, table: HolidayTable.of(dates) };
      return this.memo;
    } catch {
      return null;
    }
  }

  private writeCache(dto: CacheDto): void {
    try {
      this.options.storage?.setItem(HOLIDAYS_JP_CACHE_KEY, JSON.stringify(dto));
    } catch {
      // 保存できなくても（容量・プライベートブラウズ）、今回の一覧は使える
    }
  }
}
