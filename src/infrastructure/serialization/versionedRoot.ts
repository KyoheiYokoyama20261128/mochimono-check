import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';
import { isRecord } from './fieldReaders';

export type RawRoot = Record<string, unknown>;
/** バージョン n の root を n + 1 に変換する関数（キーは移行「元」のバージョン） */
export type RootMigration = (root: RawRoot) => RawRoot;

/**
 * schemaVersion を持つ root を現在の形式まで移行する（追加機能の各キー共通。既存のリストの migrations.ts と同じ規則）。
 * アプリより新しい形式は NewerSchemaVersionError、知らない形式は UnsupportedSchemaVersionError
 */
export function migrateRoot(raw: unknown, current: number, migrations: Readonly<Record<number, RootMigration>>): RawRoot {
  if (!isRecord(raw)) throw new CorruptDataError('保存データの形式が不正です');
  let root = raw;
  const version = root.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new UnsupportedSchemaVersionError(version);
  }
  if (version > current) throw new NewerSchemaVersionError(version);
  for (let v = version; v < current; v++) {
    const migrate = migrations[v];
    if (migrate === undefined) throw new UnsupportedSchemaVersionError(version);
    root = migrate(root);
  }
  return root;
}
