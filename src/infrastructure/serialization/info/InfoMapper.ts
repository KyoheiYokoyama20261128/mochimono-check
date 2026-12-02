import type { MemberId } from '../../../domain/household/Member';
import { InfoEntry } from '../../../domain/info/InfoEntry';
import { InfoSource, INFO_METHODS, type InfoMethod } from '../../../domain/info/InfoSource';
import { InfoSourceEntry } from '../../../domain/info/InfoSourceEntry';
import { YearMonth, YearMonthRange } from '../../../domain/info/YearMonth';
import { LocalDate } from '../../../domain/shared/LocalDate';
import { CorruptDataError } from '../errors';
import { isRecord, parseDate, requireNumber, requireString, requireStringOrNull } from '../fieldReaders';
import { migrateRoot, type RootMigration } from '../versionedRoot';

/** mochimono-check:info:v1 の形式（design-advice.md 2.2） */
export const INFO_SCHEMA_VERSION = 1;
export const INFO_MIGRATIONS: Readonly<Record<number, RootMigration>> = {};

export interface InfoEntryDto {
  id: string;
  position: number;
  date: string | null;
  month: string | null;
  heading: string;
  targets: string[];
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface InfoSourceDto {
  id: string;
  title: string;
  method: InfoMethod;
  fileName: string | null;
  period: { from: string; to: string };
  createdBy: MemberId | null;
  updatedBy: MemberId | null;
  createdAt: string;
  updatedAt: string;
  entries: InfoEntryDto[];
}

export interface InfoRootDto {
  schemaVersion: number;
  sources: InfoSourceDto[];
}

function rec(v: unknown, path: string): Record<string, unknown> {
  if (!isRecord(v)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return v;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new CorruptDataError(`${path} が配列ではありません`);
  return v;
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

export function parseYearMonth(text: string, path: string): YearMonth {
  return domain(path, () => YearMonth.parse(text));
}

export function parseLocalDate(text: string, path: string): LocalDate {
  return domain(path, () => LocalDate.parse(text));
}

export function parseMethod(v: unknown, path: string): InfoMethod {
  if (typeof v !== 'string' || !INFO_METHODS.includes(v as InfoMethod)) throw new CorruptDataError(`${path} が不正です`);
  return v as InfoMethod;
}

export function stringArray(v: unknown, path: string): string[] {
  return arr(v, path).map((x, i) => {
    if (typeof x !== 'string') throw new CorruptDataError(`${path}[${i}] が文字列ではありません`);
    return x;
  });
}

function entryToDto(e: InfoEntry): InfoEntryDto {
  return {
    id: e.id,
    position: e.position,
    date: e.date?.toString() ?? null,
    month: e.month?.toString() ?? null,
    heading: e.heading,
    targets: [...e.targets],
    content: e.content,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

function entryFromDto(v: unknown, sourceId: string, path: string): InfoEntry {
  const o = rec(v, path);
  const date = requireStringOrNull(o, 'date', path);
  const month = requireStringOrNull(o, 'month', path);
  const snapshot = {
    id: requireString(o, 'id', path),
    sourceId,
    position: requireNumber(o, 'position', path),
    date: date === null ? null : parseLocalDate(date, `${path}.date`),
    month: month === null ? null : parseYearMonth(month, `${path}.month`),
    heading: requireString(o, 'heading', path),
    targets: stringArray(o.targets, `${path}.targets`),
    content: requireString(o, 'content', path),
    createdAt: parseDate(o, 'createdAt', path),
    updatedAt: parseDate(o, 'updatedAt', path),
  };
  return domain(path, () => InfoEntry.restore(snapshot));
}

export const InfoMapper = {
  toDto(x: InfoSourceEntry): InfoSourceDto {
    const s = x.source;
    return {
      id: s.id,
      title: s.title,
      method: s.method,
      fileName: s.fileName,
      period: { from: s.period.from.toString(), to: s.period.to.toString() },
      createdBy: s.createdBy,
      updatedBy: s.updatedBy,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      entries: x.entries.map(entryToDto),
    };
  },

  fromDto(v: unknown, path: string): InfoSourceEntry {
    const o = rec(v, path);
    const period = rec(o.period, `${path}.period`);
    const from = parseYearMonth(requireString(period, 'from', `${path}.period`), `${path}.period.from`);
    const to = parseYearMonth(requireString(period, 'to', `${path}.period`), `${path}.period.to`);
    const id = requireString(o, 'id', path);
    const snapshot = {
      id,
      title: requireString(o, 'title', path),
      method: parseMethod(o.method, `${path}.method`),
      fileName: requireStringOrNull(o, 'fileName', path),
      period: domain(`${path}.period`, () => YearMonthRange.of(from, to)),
      createdBy: requireStringOrNull(o, 'createdBy', path),
      updatedBy: requireStringOrNull(o, 'updatedBy', path),
      createdAt: parseDate(o, 'createdAt', path),
      updatedAt: parseDate(o, 'updatedAt', path),
    };
    const source = domain(path, () => InfoSource.restore(snapshot));
    const entries = arr(o.entries, `${path}.entries`).map((e, i) => entryFromDto(e, id, `${path}.entries[${i}]`));
    return domain(path, () => InfoSourceEntry.restore(source, entries));
  },

  toRoot(items: readonly InfoSourceEntry[]): InfoRootDto {
    return { schemaVersion: INFO_SCHEMA_VERSION, sources: items.map((x) => InfoMapper.toDto(x)) };
  },

  /** root を移行して資料の生データの配列を返す。新しい形式は NewerSchemaVersionError */
  rawSourcesFromRoot(raw: unknown): unknown[] {
    const root = migrateRoot(raw, INFO_SCHEMA_VERSION, INFO_MIGRATIONS);
    return arr(root.sources, 'sources');
  },
};
