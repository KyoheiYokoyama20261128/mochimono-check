import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';

/** 現在の保存形式のバージョン。形式を変えたら上げて、MIGRATIONS に移行処理を足す */
export const CURRENT_SCHEMA_VERSION = 1;

type RawRoot = Record<string, unknown>;

/** バージョン n の root を n + 1 に変換する関数 */
export type Migration = (root: RawRoot) => RawRoot;

/**
 * キーは移行「元」のバージョン。例（第2段階）:
 *   1: (root) => ({ ...root, schemaVersion: 2, checklists: root.checklists.map(...checkedBy: null...) })
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

function isRecord(value: unknown): value is RawRoot {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 保存データ（JSON.parse 済み）を現在のバージョンの形に移行する。
 * 中身（各リスト）の検証はしない。それは ChecklistMapper の役割。
 * root がオブジェクトでない・schemaVersion が不正／未対応なら例外。
 * schemaVersion が currentVersion より新しい整数なら NewerSchemaVersionError（壊れたデータとは区別する）。
 */
export function migrate(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  currentVersion: number = CURRENT_SCHEMA_VERSION,
): RawRoot & { schemaVersion: number } {
  if (!isRecord(raw)) throw new CorruptDataError('データの形式が不正です');
  let root: RawRoot = raw;
  const initial = root.schemaVersion;
  if (typeof initial === 'number' && Number.isInteger(initial) && initial > currentVersion) {
    throw new NewerSchemaVersionError(initial);
  }
  if (typeof initial !== 'number' || !Number.isInteger(initial) || initial < 1 || initial > currentVersion) {
    throw new UnsupportedSchemaVersionError(initial);
  }
  let version: number = initial;
  while (version < currentVersion) {
    const step = migrations[version];
    if (step === undefined) throw new UnsupportedSchemaVersionError(version);
    root = step(root);
    if (!isRecord(root) || root.schemaVersion !== version + 1) {
      throw new CorruptDataError(`schemaVersion ${version} からの移行に失敗しました`);
    }
    version += 1;
  }
  return { ...root, schemaVersion: version };
}
