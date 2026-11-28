import { describe, expect, it } from 'vitest';
import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';
import { CURRENT_SCHEMA_VERSION, migrate, type Migration } from './migrations';

describe('migrate', () => {
  it('現在のバージョンはそのまま返す', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    const root = { schemaVersion: 1, checklists: [] };
    expect(migrate(root)).toEqual(root);
  });

  it('root がオブジェクトでなければ CorruptDataError', () => {
    expect(() => migrate(null)).toThrow(CorruptDataError);
    expect(() => migrate([])).toThrow(CorruptDataError);
    expect(() => migrate('x')).toThrow(CorruptDataError);
  });

  it.each([undefined, 0, 2, 1.5, '1'])('schemaVersion %j は UnsupportedSchemaVersionError', (v) => {
    expect(() => migrate({ schemaVersion: v, checklists: [] })).toThrow(UnsupportedSchemaVersionError);
  });

  it('現在より新しい整数の schemaVersion は NewerSchemaVersionError（壊れたデータと区別する）', () => {
    const error = (() => {
      try {
        migrate({ schemaVersion: 2, checklists: [] });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(NewerSchemaVersionError);
    expect((error as NewerSchemaVersionError).schemaVersion).toBe(2);
    expect(() => migrate({ schemaVersion: 4 }, {}, 3)).toThrow(NewerSchemaVersionError);
  });

  it.each([undefined, 0, 1.5, '1', '2'])('不正な schemaVersion %j は NewerSchemaVersionError ではない', (v) => {
    expect(() => migrate({ schemaVersion: v })).not.toThrow(NewerSchemaVersionError);
  });

  // 将来のバージョン追加を想定した仕組みのテスト（移行表を注入）
  const table: Record<number, Migration> = {
    1: (r) => ({ ...r, schemaVersion: 2, v2: true }),
    2: (r) => ({ ...r, schemaVersion: 3, v3: true }),
  };

  it('古いバージョンから順に移行を適用する', () => {
    expect(migrate({ schemaVersion: 1, checklists: [] }, table, 3)).toEqual({
      schemaVersion: 3,
      checklists: [],
      v2: true,
      v3: true,
    });
    expect(migrate({ schemaVersion: 2, checklists: [] }, table, 3)).toEqual({ schemaVersion: 3, checklists: [], v3: true });
  });

  it('移行処理が欠けている・バージョンを上げない移行はエラー', () => {
    expect(() => migrate({ schemaVersion: 1 }, { 2: table[2]! }, 3)).toThrow(UnsupportedSchemaVersionError);
    expect(() => migrate({ schemaVersion: 1 }, { 1: (r) => r }, 2)).toThrow(CorruptDataError);
  });
});
