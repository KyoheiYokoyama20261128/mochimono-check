import { OfflineError } from '../../application/errors';
import type { HouseholdId } from '../../domain/household/Member';
import { InfoEntry } from '../../domain/info/InfoEntry';
import { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import { InfoSource } from '../../domain/info/InfoSource';
import { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import { YearMonthRange } from '../../domain/info/YearMonth';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { CorruptDataError } from '../serialization/errors';
import { isRecord, parseDate, requireNumber, requireString, requireStringOrNull } from '../serialization/fieldReaders';
import { parseLocalDate, parseMethod, parseYearMonth, stringArray } from '../serialization/info/InfoMapper';
import { toAppError, toRemoteCallError } from './errors';
import type { InfoEntryPayload, InfoRemoteApi, InfoSourcePayload } from './InfoRemoteApi';
import { RemoteChangeNotifier } from './RemoteChangeNotifier';

export interface SupabaseInfoRepositoryOptions {
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  coalesceMs?: number;
  closeDelayMs?: number;
}

function rec(v: unknown, path: string): Record<string, unknown> {
  if (!isRecord(v)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return v;
}

function optionalString(o: Record<string, unknown>, key: string): string | null {
  return typeof o[key] === 'string' ? o[key] : null;
}

/** ドメインの検証エラーも CorruptDataError にする */
function domain<T>(path: string, make: () => T): T {
  try {
    return make();
  } catch (e) {
    if (e instanceof CorruptDataError) throw e;
    throw new CorruptDataError(`${path} が不正です（${e instanceof Error ? e.message : String(e)}）`, { cause: e });
  }
}

/** info_sources（+ 埋め込んだ info_entries）の行 ⇔ InfoSourceEntry（design-advice.md 2.6） */
export const SupabaseInfoRowMapper = {
  toPayload(x: InfoSourceEntry): { source: InfoSourcePayload; entries: InfoEntryPayload[] } {
    const s = x.source;
    return {
      source: {
        id: s.id,
        title: s.title,
        method: s.method,
        file_name: s.fileName,
        period_from: s.period.from.toString(),
        period_to: s.period.to.toString(),
        created_at: s.createdAt.toISOString(),
        updated_at: s.updatedAt.toISOString(),
      },
      entries: x.entries.map((e) => ({
        id: e.id,
        date: e.date?.toString() ?? null,
        month: e.month?.toString() ?? null,
        heading: e.heading,
        targets: [...e.targets],
        content: e.content,
        created_at: e.createdAt.toISOString(),
        updated_at: e.updatedAt.toISOString(),
      })),
    };
  },

  fromRow(v: unknown, path = 'info_source'): InfoSourceEntry {
    const o = rec(v, path);
    const id = requireString(o, 'id', path);
    const from = parseYearMonth(requireString(o, 'period_from', path), `${path}.period_from`);
    const to = parseYearMonth(requireString(o, 'period_to', path), `${path}.period_to`);
    const source = domain(path, () =>
      InfoSource.restore({
        id,
        title: requireString(o, 'title', path),
        method: parseMethod(o.method, `${path}.method`),
        fileName: optionalString(o, 'file_name'),
        period: YearMonthRange.of(from, to),
        // メンバーが抜けると null になる
        createdBy: optionalString(o, 'created_by'),
        updatedBy: optionalString(o, 'updated_by'),
        createdAt: parseDate(o, 'created_at', path),
        updatedAt: parseDate(o, 'updated_at', path),
      }),
    );
    const rows = o.info_entries ?? [];
    if (!Array.isArray(rows)) throw new CorruptDataError(`${path}.info_entries が配列ではありません`);
    const entries = rows.map((r, i) => {
      const p = `${path}.info_entries[${i}]`;
      const e = rec(r, p);
      const date = requireStringOrNull(e, 'date', p);
      const month = requireStringOrNull(e, 'month', p);
      const snapshot = {
        id: requireString(e, 'id', p),
        sourceId: id,
        position: requireNumber(e, 'position', p),
        date: date === null ? null : parseLocalDate(date, `${p}.date`),
        month: month === null ? null : parseYearMonth(month, `${p}.month`),
        heading: requireString(e, 'heading', p),
        targets: stringArray(e.targets, `${p}.targets`),
        content: requireString(e, 'content', p),
        createdAt: parseDate(e, 'created_at', p),
        updatedAt: parseDate(e, 'updated_at', p),
      };
      return domain(p, () => InfoEntry.restore(snapshot));
    });
    return domain(path, () => InfoSourceEntry.restore(source, entries));
  },
};

const isNetwork = (e: unknown) => e instanceof OfflineError || toRemoteCallError(e).kind === 'network';

/**
 * 共有モードの登録情報（世帯で共有。資料単位の後勝ち）。読み込みは select、書き込みは RPC。
 * 通信できないときは最後に読み込んだ一覧を返す（design-advice.md 5.5 オフライン）
 */
export class SupabaseInfoRepository implements InfoRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;
  private cached: InfoLibrary | null = null;

  constructor(
    private readonly api: InfoRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseInfoRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier(
      (h) => api.subscribeSources(householdId, h, (id) => this.cached?.find(id) != null),
      options,
    );
  }

  async load(): Promise<InfoLibrary> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchSources(this.householdId);
    } catch (e) {
      if (isNetwork(e) && this.cached !== null) return this.cached;
      throw toAppError(e, 'read');
    }
    const items: InfoSourceEntry[] = [];
    rows.forEach((row, i) => {
      try {
        items.push(SupabaseInfoRowMapper.fromRow(row, `info_sources[${i}]`));
      } catch (e) {
        // 読めない資料は読み飛ばす（サーバーのデータは消さない）
        this.logger.warn('[mochimono-check] 読めない資料を読み飛ばしました', e);
      }
    });
    this.cached = InfoLibrary.of(items);
    return this.cached;
  }

  async saveSource(entry: InfoSourceEntry): Promise<void> {
    const { source, entries } = SupabaseInfoRowMapper.toPayload(entry);
    try {
      await this.api.saveSource(source, entries);
    } catch (e) {
      throw toAppError(e, 'write');
    }
    this.cached = this.cached?.withEntry(entry) ?? null;
    this.notifier.notifyLocal();
  }

  async deleteSource(sourceId: string): Promise<void> {
    try {
      await this.api.deleteSource(sourceId);
    } catch (e) {
      throw toAppError(e, 'write');
    }
    this.cached = this.cached?.withoutSource(sourceId) ?? null;
    this.notifier.notifyLocal();
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }
}
