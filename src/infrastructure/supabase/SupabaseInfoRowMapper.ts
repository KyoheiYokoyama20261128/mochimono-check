import { InfoEntry } from '../../domain/info/InfoEntry';
import { InfoSource } from '../../domain/info/InfoSource';
import { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import { YearMonthRange } from '../../domain/info/YearMonth';
import { CorruptDataError } from '../serialization/errors';
import { isRecord, parseDate, requireNumber, requireString, requireStringOrNull } from '../serialization/fieldReaders';
import { parseLocalDate, parseMethod, parseYearMonth, stringArray } from '../serialization/info/InfoMapper';
import type { InfoEntryPayload, InfoSourcePayload } from './infoRows';

// ブラウザ・supabase-js に依存しない（中継サーバーからも読む。design.md 5.17）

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
