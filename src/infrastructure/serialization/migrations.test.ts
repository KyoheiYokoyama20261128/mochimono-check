import { describe, expect, it } from 'vitest';
import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';
import { CURRENT_SCHEMA_VERSION, migrate, MIGRATIONS, type Migration } from './migrations';

describe('migrate', () => {
  it('現在のバージョンはそのまま返す', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(5);
    const root = { schemaVersion: 5, checklists: [] };
    expect(migrate(root)).toEqual(root);
  });

  it('root がオブジェクトでなければ CorruptDataError', () => {
    expect(() => migrate(null)).toThrow(CorruptDataError);
    expect(() => migrate([])).toThrow(CorruptDataError);
    expect(() => migrate('x')).toThrow(CorruptDataError);
  });

  it.each([undefined, 0, 1.5, '1'])('schemaVersion %j は UnsupportedSchemaVersionError', (v) => {
    expect(() => migrate({ schemaVersion: v, checklists: [] })).toThrow(UnsupportedSchemaVersionError);
  });

  it('現在より新しい整数の schemaVersion は NewerSchemaVersionError（壊れたデータと区別する）', () => {
    const error = (() => {
      try {
        migrate({ schemaVersion: 6, checklists: [] });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(NewerSchemaVersionError);
    expect((error as NewerSchemaVersionError).schemaVersion).toBe(6);
    expect(() => migrate({ schemaVersion: 4 }, {}, 3)).toThrow(NewerSchemaVersionError);
  });

  it.each([undefined, 0, 1.5, '1', '3'])('不正な schemaVersion %j は NewerSchemaVersionError ではない', (v) => {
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

describe('MIGRATIONS[1]（v1 → v2、9.7）', () => {
  const v1 = {
    schemaVersion: 1,
    exportedAt: '2026-11-28T07:10:00.000Z',
    checklists: [
      {
        id: 'c1',
        name: '保育園',
        lastResetAt: '2026-11-28T06:50:00.000Z',
        createdAt: '2026-11-28T07:00:00.000Z',
        updatedAt: '2026-11-28T07:05:00.000Z',
        items: [
          {
            id: 'i1',
            name: '着替え',
            quantity: 3,
            sortOrder: 1000,
            checkedAt: '2026-11-28T07:01:00.000Z',
            createdAt: '2026-11-28T07:01:00.000Z',
            updatedAt: '2026-11-28T07:01:00.000Z',
          },
        ],
      },
    ],
  };

  it('lastResetBy・checkedBy に null を入れ、他はそのまま残す', () => {
    const migrated = MIGRATIONS[1]!(v1);
    expect(migrated).toEqual({
      schemaVersion: 2,
      exportedAt: v1.exportedAt,
      checklists: [
        {
          ...v1.checklists[0],
          lastResetBy: null,
          items: [{ ...v1.checklists[0]!.items[0], checkedBy: null }],
        },
      ],
    });
  });

  it('元のオブジェクトを書き換えない', () => {
    const input = structuredClone(v1);
    migrate(input);
    expect(input).toEqual(v1);
  });

  it('壊れたリスト・持ち物はそのまま残す（Mapper で1件ずつ読み飛ばすため）', () => {
    const raw = {
      schemaVersion: 1,
      checklists: [null, 'x', { id: 'c2', items: 'broken' }, { id: 'c3', items: [null, 1, { id: 'i' }] }],
    };
    const migrated = MIGRATIONS[1]!(raw);
    expect(migrated.checklists).toEqual([
      null,
      'x',
      { id: 'c2', lastResetBy: null, items: 'broken' },
      { id: 'c3', lastResetBy: null, items: [null, 1, { id: 'i', checkedBy: null }] },
    ]);
  });

  it('checklists が配列でなければそのまま（Mapper が CorruptDataError にする）', () => {
    expect(MIGRATIONS[1]!({ schemaVersion: 1, checklists: {} })).toEqual({ schemaVersion: 2, checklists: {} });
    expect(migrate({ schemaVersion: 1 })).toEqual({ schemaVersion: 5, checklists: undefined });
  });

  it('リストが0件でも移行できる', () => {
    expect(migrate({ schemaVersion: 1, checklists: [] })).toEqual({ schemaVersion: 5, checklists: [] });
  });

  it('migrate は v1 から v5 まで続けて移行する（誰が・icon・weekdays・onlyOn はすべて null）', () => {
    const migrated = migrate(v1);
    expect(migrated).toEqual({
      schemaVersion: 5,
      exportedAt: v1.exportedAt,
      checklists: [
        {
          ...v1.checklists[0],
          lastResetBy: null,
          items: [{ ...v1.checklists[0]!.items[0], checkedBy: null, icon: null, weekdays: null, onlyOn: null }],
        },
      ],
    });
  });
});

describe('MIGRATIONS[2]（v2 → v3、5.7）', () => {
  const v2 = {
    schemaVersion: 2,
    exportedAt: '2026-11-29T07:10:00.000Z',
    checklists: [
      {
        id: 'c1',
        name: '保育園',
        lastResetAt: '2026-11-28T06:50:00.000Z',
        lastResetBy: 'm1',
        createdAt: '2026-11-28T07:00:00.000Z',
        updatedAt: '2026-11-28T07:05:00.000Z',
        items: [
          {
            id: 'i1',
            name: '着替え',
            quantity: 3,
            sortOrder: 1000,
            checkedAt: '2026-11-28T07:01:00.000Z',
            checkedBy: 'm2',
            createdAt: '2026-11-28T07:01:00.000Z',
            updatedAt: '2026-11-28T07:01:00.000Z',
          },
        ],
      },
    ],
  };

  it('持ち物に icon: null を入れ、他はそのまま残す（続けて v4 の weekdays・v5 の onlyOn も null で入る）', () => {
    expect(MIGRATIONS[2]!(v2)).toEqual({
      ...v2,
      schemaVersion: 3,
      checklists: [{ ...v2.checklists[0], items: [{ ...v2.checklists[0]!.items[0], icon: null }] }],
    });
    expect(migrate(v2)).toEqual({
      ...v2,
      schemaVersion: 5,
      checklists: [
        { ...v2.checklists[0], items: [{ ...v2.checklists[0]!.items[0], icon: null, weekdays: null, onlyOn: null }] },
      ],
    });
  });

  it('元のオブジェクトを書き換えない', () => {
    const input = structuredClone(v2);
    migrate(input);
    expect(input).toEqual(v2);
  });

  it('壊れたリスト・持ち物はそのまま残す（Mapper で1件ずつ読み飛ばすため）', () => {
    const raw = {
      schemaVersion: 2,
      checklists: [null, 'x', { id: 'c2', items: 'broken' }, { id: 'c3', items: [null, 1, { id: 'i' }] }],
    };
    expect(MIGRATIONS[2]!(raw).checklists).toEqual([
      null,
      'x',
      { id: 'c2', items: 'broken' },
      { id: 'c3', items: [null, 1, { id: 'i', icon: null }] },
    ]);
  });

  it('checklists が配列でなければそのまま', () => {
    expect(MIGRATIONS[2]!({ schemaVersion: 2, checklists: {} })).toEqual({ schemaVersion: 3, checklists: {} });
  });
});

describe('MIGRATIONS[3]（v3 → v4、5.9）', () => {
  const v3 = {
    schemaVersion: 3,
    exportedAt: '2026-12-05T07:10:00.000Z',
    checklists: [
      {
        id: 'c1',
        name: '保育園',
        lastResetAt: null,
        lastResetBy: null,
        createdAt: '2026-12-05T07:00:00.000Z',
        updatedAt: '2026-12-05T07:05:00.000Z',
        items: [
          {
            id: 'i1',
            name: 'シーツ',
            quantity: 1,
            sortOrder: 1000,
            checkedAt: null,
            checkedBy: null,
            icon: 'futon',
            createdAt: '2026-12-05T07:01:00.000Z',
            updatedAt: '2026-12-05T07:01:00.000Z',
          },
        ],
      },
    ],
  };

  it('持ち物に weekdays: null（毎日）を入れ、他はそのまま残す', () => {
    expect(MIGRATIONS[3]!(v3)).toEqual({
      ...v3,
      schemaVersion: 4,
      checklists: [{ ...v3.checklists[0], items: [{ ...v3.checklists[0]!.items[0], weekdays: null }] }],
    });
    expect(migrate(v3).schemaVersion).toBe(5);
  });

  it('元のオブジェクトを書き換えない', () => {
    const input = structuredClone(v3);
    migrate(input);
    expect(input).toEqual(v3);
  });

  it('壊れたリスト・持ち物はそのまま残す（Mapper で1件ずつ読み飛ばすため）', () => {
    const raw = {
      schemaVersion: 3,
      checklists: [null, 'x', { id: 'c2', items: 'broken' }, { id: 'c3', items: [null, 1, { id: 'i' }] }],
    };
    expect(MIGRATIONS[3]!(raw).checklists).toEqual([
      null,
      'x',
      { id: 'c2', items: 'broken' },
      { id: 'c3', items: [null, 1, { id: 'i', weekdays: null }] },
    ]);
  });

  it('checklists が配列でなければそのまま', () => {
    expect(MIGRATIONS[3]!({ schemaVersion: 3, checklists: {} })).toEqual({ schemaVersion: 4, checklists: {} });
  });
});

describe('MIGRATIONS[4]（v4 → v5、5.10）', () => {
  const v4 = {
    schemaVersion: 4,
    exportedAt: '2026-12-05T08:10:00.000Z',
    checklists: [
      {
        id: 'c1',
        name: '保育園',
        lastResetAt: null,
        lastResetBy: null,
        createdAt: '2026-12-05T07:00:00.000Z',
        updatedAt: '2026-12-05T07:05:00.000Z',
        items: [
          {
            id: 'i1',
            name: 'シーツ',
            quantity: 1,
            sortOrder: 1000,
            checkedAt: null,
            checkedBy: null,
            icon: 'futon',
            weekdays: [1],
            createdAt: '2026-12-05T07:01:00.000Z',
            updatedAt: '2026-12-05T07:01:00.000Z',
          },
        ],
      },
    ],
  };

  it('持ち物に onlyOn: null（今回だけでない）を入れ、他はそのまま残す', () => {
    expect(migrate(v4)).toEqual({
      ...v4,
      schemaVersion: 5,
      checklists: [{ ...v4.checklists[0], items: [{ ...v4.checklists[0]!.items[0], onlyOn: null }] }],
    });
  });

  it('元のオブジェクトを書き換えない', () => {
    const input = structuredClone(v4);
    migrate(input);
    expect(input).toEqual(v4);
  });

  it('壊れたリスト・持ち物はそのまま残す（Mapper で1件ずつ読み飛ばすため）', () => {
    const raw = {
      schemaVersion: 4,
      checklists: [null, 'x', { id: 'c2', items: 'broken' }, { id: 'c3', items: [null, 1, { id: 'i' }] }],
    };
    expect(MIGRATIONS[4]!(raw).checklists).toEqual([
      null,
      'x',
      { id: 'c2', items: 'broken' },
      { id: 'c3', items: [null, 1, { id: 'i', onlyOn: null }] },
    ]);
  });

  it('checklists が配列でなければそのまま', () => {
    expect(MIGRATIONS[4]!({ schemaVersion: 4, checklists: {} })).toEqual({ schemaVersion: 5, checklists: {} });
  });
});
