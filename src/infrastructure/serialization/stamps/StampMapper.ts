import { LocalDate } from '../../../domain/shared/LocalDate';
import { StampBook, type Stamp } from '../../../domain/stamps/StampBook';
import { CorruptDataError } from '../errors';
import { isRecord, parseDate } from '../fieldReaders';
import { migrateRoot, type RootMigration } from '../versionedRoot';

/** mochimono-check:stamps:v1 の形式（design.md 5.15） */
export const STAMPS_SCHEMA_VERSION = 1;
export const STAMPS_MIGRATIONS: Readonly<Record<number, RootMigration>> = {};

export interface StampsRootDto {
  schemaVersion: number;
  stamps: { day: string; stampedAt: string }[];
}

/** "YYYY-MM-DD" を LocalDate に（不正なら CorruptDataError） */
export function stampDayFromRaw(v: unknown, path: string): LocalDate {
  if (typeof v !== 'string') throw new CorruptDataError(`${path} が不正です`);
  try {
    return LocalDate.parse(v);
  } catch (e) {
    throw new CorruptDataError(`${path} が不正です`, { cause: e });
  }
}

export const StampMapper = {
  toRoot(book: StampBook): StampsRootDto {
    return {
      schemaVersion: STAMPS_SCHEMA_VERSION,
      stamps: book.stamps.map((s) => ({ day: s.day.toString(), stampedAt: s.stampedAt.toISOString() })),
    };
  },

  fromRoot(raw: unknown): StampBook {
    const root = migrateRoot(raw, STAMPS_SCHEMA_VERSION, STAMPS_MIGRATIONS);
    if (!Array.isArray(root.stamps)) throw new CorruptDataError('stamps が配列ではありません');
    const stamps: Stamp[] = root.stamps.map((x: unknown, i: number) => {
      const path = `stamps[${i}]`;
      if (!isRecord(x)) throw new CorruptDataError(`${path} が不正です`);
      return { day: stampDayFromRaw(x.day, `${path}.day`), stampedAt: parseDate(x, 'stampedAt', path) };
    });
    return StampBook.of(stamps);
  },
};
