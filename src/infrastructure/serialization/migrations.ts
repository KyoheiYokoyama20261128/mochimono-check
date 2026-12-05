import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';

/** 現在の保存形式のバージョン。形式を変えたら上げて、MIGRATIONS に移行処理を足す */
export const CURRENT_SCHEMA_VERSION = 5;

type RawRoot = Record<string, unknown>;

/** バージョン n の root を n + 1 に変換する関数 */
export type Migration = (root: RawRoot) => RawRoot;

function isRecord(value: unknown): value is RawRoot {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** キーは移行「元」のバージョン */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  /**
   * v1 → v2（9.7）: リストに lastResetBy、持ち物に checkedBy を null（記録なし）で足す。
   * 壊れたリスト・持ち物はそのまま残し、ChecklistMapper の検証で1件ずつ読み飛ばす（5.2 のまま）
   */
  1: (root) => ({
    ...root,
    schemaVersion: 2,
    checklists: Array.isArray(root.checklists)
      ? root.checklists.map((c: unknown) =>
          isRecord(c)
            ? {
                ...c,
                lastResetBy: null,
                items: Array.isArray(c.items)
                  ? c.items.map((i: unknown) => (isRecord(i) ? { ...i, checkedBy: null } : i))
                  : c.items,
              }
            : c,
        )
      : root.checklists,
  }),
  /**
   * v2 → v3（5.7）: 持ち物に icon を null（アイコンなし）で足す。
   * 壊れたリスト・持ち物はそのまま残し、ChecklistMapper の検証で1件ずつ読み飛ばす
   */
  2: (root) => ({
    ...root,
    schemaVersion: 3,
    checklists: Array.isArray(root.checklists)
      ? root.checklists.map((c: unknown) =>
          isRecord(c) && Array.isArray(c.items)
            ? { ...c, items: c.items.map((i: unknown) => (isRecord(i) ? { ...i, icon: null } : i)) }
            : c,
        )
      : root.checklists,
  }),
  /**
   * v3 → v4（5.9）: 持ち物に weekdays を null（毎日）で足す。
   * 壊れたリスト・持ち物はそのまま残し、ChecklistMapper の検証で1件ずつ読み飛ばす
   */
  3: (root) => ({
    ...root,
    schemaVersion: 4,
    checklists: Array.isArray(root.checklists)
      ? root.checklists.map((c: unknown) =>
          isRecord(c) && Array.isArray(c.items)
            ? { ...c, items: c.items.map((i: unknown) => (isRecord(i) ? { ...i, weekdays: null } : i)) }
            : c,
        )
      : root.checklists,
  }),
  /**
   * v4 → v5（5.10）: 持ち物に onlyOn を null（今回だけでない）で足す。
   * 壊れたリスト・持ち物はそのまま残し、ChecklistMapper の検証で1件ずつ読み飛ばす
   */
  4: (root) => ({
    ...root,
    schemaVersion: 5,
    checklists: Array.isArray(root.checklists)
      ? root.checklists.map((c: unknown) =>
          isRecord(c) && Array.isArray(c.items)
            ? { ...c, items: c.items.map((i: unknown) => (isRecord(i) ? { ...i, onlyOn: null } : i)) }
            : c,
        )
      : root.checklists,
  }),
};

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
