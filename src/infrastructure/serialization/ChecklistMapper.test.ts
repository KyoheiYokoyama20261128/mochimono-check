import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import type {
  ChecklistDtoV1,
  ChecklistDtoV2,
  ChecklistDtoV3,
  ChecklistDtoV4,
  ChecklistDtoV5,
  ChecklistDtoV6,
  ChecklistDtoV7,
  StorageRootV1,
  StorageRootV2,
  StorageRootV3,
  StorageRootV4,
  StorageRootV5,
  StorageRootV6,
  StorageRootV7,
} from './ChecklistDto';
import { ChecklistMapper } from './ChecklistMapper';
import { CorruptDataError, NewerSchemaVersionError, UnsupportedSchemaVersionError } from './errors';
import { JsonBackupSerializer } from './JsonBackupSerializer';

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);

function sample(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: at(0) })
    .addItem({ id: 'i1', name: '着替え', quantity: 3, icon: 'long-sleeve' }, at(1))
    .addItem({ id: 'i2', name: '連絡帳', quantity: 1, weekdays: [1, 4] }, at(2))
    .toggleItem('i1', at(3), 'm1')
    .reset(at(4), 'm2')
    .toggleItem('i2', at(5), 'm1')
    .moveItem('i2', 0, at(6));
}

/** 第1段階（v1）の形式のリスト */
function validDtoV1(): ChecklistDtoV1 {
  return {
    id: '6f1c2a8e-3b4d-4c5e-9f00-1a2b3c4d5e6f',
    name: '保育園',
    lastResetAt: '2026-11-28T06:50:00.000Z',
    createdAt: '2026-11-28T07:00:00.000Z',
    updatedAt: '2026-11-28T07:05:00.000Z',
    items: [
      {
        id: '0b9e',
        name: '着替え',
        quantity: 3,
        sortOrder: 1000,
        checkedAt: '2026-11-28T12:10:00.000Z',
        createdAt: '2026-11-28T07:01:00.000Z',
        updatedAt: '2026-11-28T12:10:00.000Z',
      },
      {
        id: '4a7d',
        name: '連絡帳',
        quantity: 1,
        sortOrder: 2000,
        checkedAt: null,
        createdAt: '2026-11-28T07:02:00.000Z',
        updatedAt: '2026-11-28T07:02:00.000Z',
      },
    ],
  };
}

/** v2 の形式のリスト。誰がチェック／リセットしたかが入っている */
function validDtoV2(): ChecklistDtoV2 {
  const v1 = validDtoV1();
  return {
    ...v1,
    lastResetBy: 'member-mama',
    items: v1.items.map((i) => ({ ...i, checkedBy: i.checkedAt === null ? null : 'member-papa' })),
  };
}

/** v3 の形式のリスト。1件目にアイコンがある（5.7） */
function validDtoV3(): ChecklistDtoV3 {
  const v2 = validDtoV2();
  return { ...v2, items: v2.items.map((i, n) => ({ ...i, icon: n === 0 ? 'long-sleeve' : null })) };
}

/** v4 の形式のリスト。2件目は月・木だけ使う（5.9） */
function validDtoV4(): ChecklistDtoV4 {
  const v3 = validDtoV3();
  return { ...v3, items: v3.items.map((i, n) => ({ ...i, weekdays: n === 1 ? [1, 4] : null })) };
}

/** v5 の形式のリスト。1件目は 12/10 だけ使う（5.10） */
function validDtoV5(): ChecklistDtoV5 {
  const v4 = validDtoV4();
  return { ...v4, items: v4.items.map((i, n) => ({ ...i, onlyOn: n === 0 ? '2026-12-10' : null })) };
}

/** v6 の形式のリスト（5.11） */
function validDtoV6(): ChecklistDtoV6 {
  return { ...validDtoV5(), sortOrder: 2500 };
}

/** 現在（v7）の形式のリスト（5.13）。スキップはどれもしていない */
function validDto(): ChecklistDtoV7 {
  const v6 = validDtoV6();
  return { ...v6, items: v6.items.map((i) => ({ ...i, skippedAt: null, skippedBy: null })) };
}

/** v6 以前の持ち物の DTO を書き直したときの形（スキップの項目が null で付く） */
const NO_SKIP = { skippedAt: null, skippedBy: null } as const;

describe('ChecklistMapper.toDto / fromDto', () => {
  it('ドメイン → DTO → ドメインで同じ内容に戻る', () => {
    const c = sample();
    const restored = ChecklistMapper.fromDto(ChecklistMapper.toDto(c));
    expect(restored.toSnapshot()).toEqual(c.toSnapshot());
    expect(restored.isItemChecked('i1')).toBe(false);
    expect(restored.isItemChecked('i2')).toBe(true);
  });

  it('DTO → ドメイン → DTO で同じ内容に戻る', () => {
    const dto = validDto();
    expect(ChecklistMapper.toDto(ChecklistMapper.fromDto(dto))).toEqual(dto);
  });

  it('日時は UTC の ISO 8601 文字列で書く', () => {
    const dto = ChecklistMapper.toDto(sample());
    expect(dto.createdAt).toBe('2026-11-28T07:00:00.000Z');
    expect(dto.lastResetAt).toBe('2026-11-28T07:04:00.000Z');
    expect(dto.items.map((i) => i.checkedAt)).toEqual(['2026-11-28T07:05:00.000Z', '2026-11-28T07:03:00.000Z']);
  });

  it('JSON.stringify → JSON.parse を経ても同じ内容に戻る', () => {
    const c = sample();
    const restored = ChecklistMapper.fromDto(JSON.parse(JSON.stringify(ChecklistMapper.toDto(c))));
    expect(restored.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('checkedBy / lastResetBy を書いて読む', () => {
    const dto = ChecklistMapper.toDto(sample());
    expect(dto.lastResetBy).toBe('m2');
    expect(dto.items.map((i) => i.checkedBy)).toEqual(['m1', 'm1']);
    const local = ChecklistMapper.toDto(Checklist.create({ id: 'c', name: 'x', now: at(0) }).addItem({ id: 'i', name: 'y' }, at(1)));
    expect(local.lastResetBy).toBeNull();
    expect(local.items[0]?.checkedBy).toBeNull();
    const restored = ChecklistMapper.fromDto(validDto());
    expect(restored.lastResetBy).toBe('member-mama');
    expect(restored.getItem('0b9e').checkedBy).toBe('member-papa');
  });

  it('icon を書いて読む（5.7）', () => {
    const dto = ChecklistMapper.toDto(sample());
    expect(dto.items.map((i) => i.icon)).toEqual([null, 'long-sleeve']);
    const restored = ChecklistMapper.fromDto(validDto());
    expect(restored.getItem('0b9e').icon).toBe('long-sleeve');
    expect(restored.getItem('4a7d').icon).toBeNull();
    // 一覧に無い（新しい版の）アイコンも残す
    const future = { ...validDto(), items: [{ ...validDto().items[0]!, icon: 'future-icon' }] };
    expect(ChecklistMapper.toDto(ChecklistMapper.fromDto(future)).items[0]?.icon).toBe('future-icon');
  });

  it('weekdays を書いて読む（5.9）', () => {
    const dto = ChecklistMapper.toDto(sample());
    expect(dto.items.map((i) => i.weekdays)).toEqual([[1, 4], null]);
    const restored = ChecklistMapper.fromDto(validDto());
    expect(restored.getItem('0b9e').weekdays).toBeNull();
    expect(restored.getItem('4a7d').weekdays).toEqual([1, 4]);
    // 並びが違う・重複があっても読めて、書き直すと昇順になる
    const messy = { ...validDto(), items: [validDto().items[0]!, { ...validDto().items[1]!, weekdays: [4, 1, 4] }] };
    expect(ChecklistMapper.toDto(ChecklistMapper.fromDto(messy)).items[1]?.weekdays).toEqual([1, 4]);
  });

  it('onlyOn を書いて読む（5.10）', () => {
    const c = Checklist.create({ id: 'c', name: 'x', now: at(0) }).addItem(
      { id: 'i', name: 'お弁当', onlyOn: LocalDate.of(2026, 12, 9) },
      at(1),
    );
    const dto = ChecklistMapper.toDto(c);
    expect(dto.items[0]?.onlyOn).toBe('2026-12-09');
    expect(ChecklistMapper.fromDto(dto).getItem('i').onlyOn?.equals(LocalDate.of(2026, 12, 9))).toBe(true);
    const restored = ChecklistMapper.fromDto(validDto());
    expect(restored.getItem('0b9e').onlyOn?.toString()).toBe('2026-12-10');
    expect(restored.getItem('4a7d').onlyOn).toBeNull();
  });

  it('skippedAt / skippedBy を書いて読む（5.13）', () => {
    const dto = validDto();
    const skipped = { ...dto, items: dto.items.map((i, n) => (n === 0 ? { ...i, checkedAt: null, checkedBy: null, skippedAt: '2026-11-28T07:20:00.000Z', skippedBy: 'member-papa' } : i)) };
    const c = ChecklistMapper.fromDto(skipped);
    const first = c.items.find((i) => i.skippedAt !== null)!;
    expect(first.skippedAt?.toISOString()).toBe('2026-11-28T07:20:00.000Z');
    expect(c.isItemSkipped(first.id)).toBe(true);
    expect(ChecklistMapper.toDto(c)).toEqual(skipped);
  });

  it('リストの sortOrder を書いて読む（5.11）', () => {
    const c = Checklist.create({ id: 'c', name: 'x', now: at(0), sortOrder: -1500.5 });
    const dto = ChecklistMapper.toDto(c);
    expect(dto.sortOrder).toBe(-1500.5);
    expect(ChecklistMapper.fromDto(dto).sortOrder).toBe(-1500.5);
    expect(ChecklistMapper.fromDto(validDto()).sortOrder).toBe(2500);
  });

  it('タイムゾーン付きの日時も読める', () => {
    const dto = { ...validDto(), createdAt: '2026-11-28T16:00:00+09:00' };
    expect(ChecklistMapper.fromDto(dto).createdAt.toISOString()).toBe('2026-11-28T07:00:00.000Z');
  });

  it('余分なフィールドは無視する', () => {
    expect(() => ChecklistMapper.fromDto({ ...validDto(), extra: 1 })).not.toThrow();
  });

  const corrupt: Array<[string, (d: Record<string, unknown> & { items: Record<string, unknown>[] }) => unknown]> = [
    ['null', () => null],
    ['配列', () => []],
    ['id がない', (d) => ({ ...d, id: undefined })],
    ['id が数値', (d) => ({ ...d, id: 1 })],
    ['空の名前', (d) => ({ ...d, name: '' })],
    ['31文字の名前', (d) => ({ ...d, name: 'あ'.repeat(31) })],
    ['lastResetAt がない', (d) => {
      const copy = { ...d };
      delete copy.lastResetAt;
      return copy;
    }],
    ['日時でない文字列', (d) => ({ ...d, createdAt: 'yesterday' })],
    ['タイムゾーンなしの日時', (d) => ({ ...d, createdAt: '2026-11-28T07:00:00' })],
    ['存在しない日付', (d) => ({ ...d, updatedAt: '2026-13-45T07:00:00.000Z' })],
    ['日時が数値', (d) => ({ ...d, createdAt: 1764313200000 })],
    ['items がない', (d) => ({ ...d, items: undefined })],
    ['items がオブジェクト', (d) => ({ ...d, items: {} })],
    ['持ち物が null', (d) => ({ ...d, items: [null] })],
    ['数量 0', (d) => ({ ...d, items: [{ ...d.items[0], quantity: 0 }] })],
    ['数量が文字列', (d) => ({ ...d, items: [{ ...d.items[0], quantity: '3' }] })],
    ['数量が小数', (d) => ({ ...d, items: [{ ...d.items[0], quantity: 1.5 }] })],
    ['sortOrder がない', (d) => ({ ...d, items: [{ ...d.items[0], sortOrder: undefined }] })],
    ['checkedAt がない', (d) => ({ ...d, items: [{ ...d.items[0], checkedAt: undefined }] })],
    ['checkedAt が真偽値', (d) => ({ ...d, items: [{ ...d.items[0], checkedAt: true }] })],
    ['lastResetBy がない', (d) => {
      const copy = { ...d };
      delete copy.lastResetBy;
      return copy;
    }],
    ['lastResetBy が数値', (d) => ({ ...d, lastResetBy: 1 })],
    ['lastResetBy が空文字', (d) => ({ ...d, lastResetBy: '' })],
    ['リセットしていないのに lastResetBy がある', (d) => ({ ...d, lastResetAt: null, lastResetBy: 'm1' })],
    ['checkedBy がない', (d) => ({ ...d, items: [{ ...d.items[0], checkedBy: undefined }] })],
    ['checkedBy が数値', (d) => ({ ...d, items: [{ ...d.items[0], checkedBy: 1 }] })],
    ['checkedBy がオブジェクト', (d) => ({ ...d, items: [{ ...d.items[0], checkedBy: {} }] })],
    ['チェックしていないのに checkedBy がある', (d) => ({ ...d, items: [{ ...d.items[1], checkedBy: 'm1' }] })],
    ['v1 の形式のまま（checkedBy・lastResetBy がない）', () => validDtoV1()],
    ['icon がない', (d) => ({ ...d, items: [{ ...d.items[0], icon: undefined }] })],
    ['icon が数値', (d) => ({ ...d, items: [{ ...d.items[0], icon: 1 }] })],
    ['icon の形式が違う', (d) => ({ ...d, items: [{ ...d.items[0], icon: 'Long Sleeve' }] })],
    ['icon が空文字', (d) => ({ ...d, items: [{ ...d.items[0], icon: '' }] })],
    ['v2 の形式のまま（icon がない）', () => validDtoV2()],
    ['weekdays がない', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: undefined }] })],
    ['weekdays が数値', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: 1 }] })],
    ['weekdays に文字列', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: ['1'] }] })],
    ['weekdays が範囲外（7）', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: [7] }] })],
    ['weekdays が小数', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: [1.5] }] })],
    ['v3 の形式のまま（weekdays がない）', () => validDtoV3()],
    ['onlyOn がない', (d) => ({ ...d, items: [{ ...d.items[0], onlyOn: undefined }] })],
    ['onlyOn が数値', (d) => ({ ...d, items: [{ ...d.items[0], onlyOn: 20261210 }] })],
    ['onlyOn の形式が違う', (d) => ({ ...d, items: [{ ...d.items[0], onlyOn: '2026/12/10' }] })],
    ['onlyOn が日時', (d) => ({ ...d, items: [{ ...d.items[0], onlyOn: '2026-12-10T00:00:00.000Z' }] })],
    ['onlyOn が存在しない日付', (d) => ({ ...d, items: [{ ...d.items[0], onlyOn: '2026-02-30' }] })],
    ['曜日と日付の両方', (d) => ({ ...d, items: [{ ...d.items[0], weekdays: [1], onlyOn: '2026-12-10' }] })],
    ['v4 の形式のまま（onlyOn がない）', () => validDtoV4()],
    ['リストの sortOrder がない', (d) => ({ ...d, sortOrder: undefined })],
    ['リストの sortOrder が文字列', (d) => ({ ...d, sortOrder: '1000' })],
    ['リストの sortOrder が null', (d) => ({ ...d, sortOrder: null })],
    ['リストの sortOrder が無限大', (d) => ({ ...d, sortOrder: Infinity })],
    ['v5 の形式のまま（リストの sortOrder がない）', () => validDtoV5()],
    ['持ち物 ID の重複', (d) => ({ ...d, items: [d.items[0], d.items[0]] })],
  ];

  it.each(corrupt)('壊れたデータ（%s）は CorruptDataError', (_label, breakIt) => {
    const raw = breakIt(validDto() as unknown as Record<string, unknown> & { items: Record<string, unknown>[] });
    expect(() => ChecklistMapper.fromDto(raw)).toThrow(CorruptDataError);
  });
});

describe('ChecklistMapper.toStorageRoot / rawChecklistsFromRoot', () => {
  it('schemaVersion 7 の root を作る（exportedAt は指定時のみ）', () => {
    const root = ChecklistMapper.toStorageRoot([sample()]);
    expect(root.schemaVersion).toBe(7);
    expect('exportedAt' in root).toBe(false);
    expect(root.checklists).toHaveLength(1);
    expect(ChecklistMapper.toStorageRoot([], at(10)).exportedAt).toBe('2026-11-28T07:10:00.000Z');
  });

  it('root から各リストの DTO を取り出す', () => {
    const root: StorageRootV7 = { schemaVersion: 7, checklists: [validDto()] };
    expect(ChecklistMapper.rawChecklistsFromRoot(root)).toEqual([validDto()]);
  });

  it('v6 の root は v7 に移行して取り出し、skippedAt・skippedBy は null（スキップしていない）で読める（5.13）', () => {
    const root: StorageRootV6 = { schemaVersion: 6, checklists: [validDtoV6()] };
    const [raw] = ChecklistMapper.rawChecklistsFromRoot(root);
    const c = ChecklistMapper.fromDto(raw);
    expect(c.items.map((i) => [i.skippedAt, i.skippedBy])).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(ChecklistMapper.toDto(c)).toEqual(validDto());
  });

  it('v5 の root は v7 に移行して取り出し、リストの並び順は作成日時の順に 1000, 2000, …（5.11）', () => {
    const older = { ...validDtoV5(), id: 'c-old', createdAt: '2026-11-27T00:00:00.000Z' };
    const root: StorageRootV5 = { schemaVersion: 5, checklists: [validDtoV5(), older] };
    const [newer, old] = ChecklistMapper.rawChecklistsFromRoot(root).map((raw) => ChecklistMapper.fromDto(raw));
    expect([old?.sortOrder, newer?.sortOrder]).toEqual([1000, 2000]);
    expect(ChecklistMapper.toDto(newer!)).toEqual({
      ...validDtoV5(),
      sortOrder: 2000,
      items: validDtoV5().items.map((i) => ({ ...i, ...NO_SKIP })),
    });
  });

  it('v4 の root は v7 に移行して取り出し、onlyOn は null（今回だけでない）で読める', () => {
    const root: StorageRootV4 = { schemaVersion: 4, checklists: [validDtoV4()] };
    const [raw] = ChecklistMapper.rawChecklistsFromRoot(root);
    const c = ChecklistMapper.fromDto(raw);
    expect(c.items.map((i) => i.onlyOn)).toEqual([null, null]);
    expect(c.getItem('4a7d').weekdays).toEqual([1, 4]);
    expect(ChecklistMapper.toDto(c)).toEqual({
      ...validDtoV4(),
      sortOrder: 1000,
      items: validDtoV4().items.map((i) => ({ ...i, onlyOn: null, ...NO_SKIP })),
    });
  });

  it('v3 の root は v7 に移行して取り出し、weekdays・onlyOn は null（毎日）で読める', () => {
    const root: StorageRootV3 = { schemaVersion: 3, checklists: [validDtoV3()] };
    const [raw] = ChecklistMapper.rawChecklistsFromRoot(root);
    const c = ChecklistMapper.fromDto(raw);
    expect(c.items.map((i) => i.weekdays)).toEqual([null, null]);
    expect(c.getItem('0b9e').icon).toBe('long-sleeve');
    expect(ChecklistMapper.toDto(c)).toEqual({
      ...validDtoV3(),
      sortOrder: 1000,
      items: validDtoV3().items.map((i) => ({ ...i, weekdays: null, onlyOn: null, ...NO_SKIP })),
    });
  });

  it('v2 の root は v7 に移行して取り出し、icon・weekdays・onlyOn は null で読める', () => {
    const root: StorageRootV2 = { schemaVersion: 2, checklists: [validDtoV2()] };
    const [raw] = ChecklistMapper.rawChecklistsFromRoot(root);
    const c = ChecklistMapper.fromDto(raw);
    expect(c.items.map((i) => i.icon)).toEqual([null, null]);
    expect(c.lastResetBy).toBe('member-mama');
    expect(ChecklistMapper.toDto(c)).toEqual({
      ...validDtoV2(),
      sortOrder: 1000,
      items: validDtoV2().items.map((i) => ({ ...i, icon: null, weekdays: null, onlyOn: null, ...NO_SKIP })),
    });
  });

  it('v1 の root は v7 に移行して取り出し、誰が・icon・weekdays・onlyOn は null、並び順は 1000 で読める', () => {
    const root: StorageRootV1 = { schemaVersion: 1, checklists: [validDtoV1()] };
    const [raw] = ChecklistMapper.rawChecklistsFromRoot(root);
    const c = ChecklistMapper.fromDto(raw);
    expect(c.lastResetBy).toBeNull();
    expect(c.items.map((i) => i.checkedBy)).toEqual([null, null]);
    expect(c.lastResetAt?.toISOString()).toBe('2026-11-28T06:50:00.000Z');
    expect(c.getItem('0b9e').checkedAt?.toISOString()).toBe('2026-11-28T12:10:00.000Z');
    expect(c.isItemChecked('0b9e')).toBe(true);
    // 書き直すと v7 の形になる
    expect(ChecklistMapper.toDto(c)).toEqual({
      ...validDtoV1(),
      lastResetBy: null,
      sortOrder: 1000,
      items: validDtoV1().items.map((i) => ({ ...i, checkedBy: null, icon: null, weekdays: null, onlyOn: null, ...NO_SKIP })),
    });
  });

  it('v8 の root は NewerSchemaVersionError', () => {
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 8, checklists: [] })).toThrow(
      NewerSchemaVersionError,
    );
  });

  it('root が不正なら CorruptDataError', () => {
    expect(() => ChecklistMapper.rawChecklistsFromRoot(null)).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ checklists: [] })).toThrow(UnsupportedSchemaVersionError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 99, checklists: [] })).toThrow(
      UnsupportedSchemaVersionError,
    );
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 1, checklists: {} })).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 2, checklists: {} })).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 3, checklists: {} })).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 4, checklists: {} })).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 5, checklists: {} })).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 7, checklists: {} })).toThrow(CorruptDataError);
  });
});

describe('JsonBackupSerializer のリストの部分', () => {
  const serializer = new JsonBackupSerializer();
  const deserialize = (json: string) => serializer.deserialize(json).checklists;

  it('serialize → deserialize で同じ内容に戻る', () => {
    const lists = [sample(), Checklist.create({ id: 'c2', name: '旅行', now: at(9) })];
    const json = serializer.serialize({ checklists: lists, sources: null, settings: null, stamps: null }, at(10));
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 7, exportedAt: '2026-11-28T07:10:00.000Z' });
    expect(deserialize(json).map((c) => c.toSnapshot())).toEqual(lists.map((c) => c.toSnapshot()));
  });

  it('第1段階（v1）のバックアップを読み込める', () => {
    const v1Backup = { schemaVersion: 1, exportedAt: '2026-11-27T12:00:00.000Z', checklists: [validDtoV1()] };
    const [c] = deserialize(JSON.stringify(v1Backup));
    expect(c?.name).toBe('保育園');
    expect(c?.items).toHaveLength(2);
    expect(c?.lastResetBy).toBeNull();
    expect(c?.lastChecked()).toEqual({ at: new Date('2026-11-28T12:10:00.000Z'), by: null });
  });

  it('v2 のバックアップを読み込める（アイコンなし）', () => {
    const v2Backup = { schemaVersion: 2, exportedAt: '2026-11-28T12:00:00.000Z', checklists: [validDtoV2()] };
    const [c] = deserialize(JSON.stringify(v2Backup));
    expect(c?.items.map((i) => i.icon)).toEqual([null, null]);
    expect(c?.lastResetBy).toBe('member-mama');
  });

  it('v3 のバックアップを読み込める（曜日なし＝毎日）', () => {
    const v3Backup = { schemaVersion: 3, exportedAt: '2026-12-04T12:00:00.000Z', checklists: [validDtoV3()] };
    const [c] = deserialize(JSON.stringify(v3Backup));
    expect(c?.items.map((i) => i.weekdays)).toEqual([null, null]);
    expect(c?.hasScheduledItems()).toBe(false);
  });

  it('v4 のバックアップを読み込める（今回だけの持ち物なし）', () => {
    const v4Backup = { schemaVersion: 4, exportedAt: '2026-12-05T12:00:00.000Z', checklists: [validDtoV4()] };
    const [c] = deserialize(JSON.stringify(v4Backup));
    expect(c?.items.map((i) => i.onlyOn)).toEqual([null, null]);
    expect(c?.items.map((i) => i.weekdays)).toEqual([null, [1, 4]]);
  });

  it('v5 のバックアップを読み込める（リストの並び順は作成日時の順）', () => {
    const later = { ...validDtoV5(), id: 'c-later', name: '旅行', createdAt: '2026-11-29T00:00:00.000Z' };
    const v5Backup = { schemaVersion: 5, exportedAt: '2026-12-06T12:00:00.000Z', checklists: [later, validDtoV5()] };
    const lists = deserialize(JSON.stringify(v5Backup));
    expect(lists.map((c) => [c.name, c.sortOrder])).toEqual([
      ['旅行', 2000],
      ['保育園', 1000],
    ]);
  });

  it('v1 のバックアップでも1件でも不正なら全体を拒否する', () => {
    const bad = { schemaVersion: 1, checklists: [validDtoV1(), { ...validDtoV1(), id: 'x', name: '' }] };
    expect(() => serializer.deserialize(JSON.stringify(bad))).toThrow(CorruptDataError);
  });

  it('v8 のバックアップは NewerSchemaVersionError', () => {
    expect(() => serializer.deserialize(JSON.stringify({ schemaVersion: 8, checklists: [] }))).toThrow(
      NewerSchemaVersionError,
    );
  });

  it('不正な JSON・1件でも不正なリスト・リスト ID の重複は CorruptDataError', () => {
    expect(() => serializer.deserialize('{')).toThrow(CorruptDataError);
    const bad = { schemaVersion: 7, checklists: [validDto(), { ...validDto(), id: 'x', name: '' }] };
    expect(() => serializer.deserialize(JSON.stringify(bad))).toThrow(CorruptDataError);
    const badIcon = { schemaVersion: 7, checklists: [validDto(), { ...validDto(), id: 'x', items: [{ ...validDto().items[0], icon: 'X' }] }] };
    expect(() => serializer.deserialize(JSON.stringify(badIcon))).toThrow(CorruptDataError);
    const badWeekdays = {
      schemaVersion: 7,
      checklists: [validDto(), { ...validDto(), id: 'x', items: [{ ...validDto().items[0], weekdays: [0, 9] }] }],
    };
    expect(() => serializer.deserialize(JSON.stringify(badWeekdays))).toThrow(CorruptDataError);
    const badOnlyOn = {
      schemaVersion: 7,
      checklists: [validDto(), { ...validDto(), id: 'x', items: [{ ...validDto().items[0], onlyOn: '2026-12-32' }] }],
    };
    expect(() => serializer.deserialize(JSON.stringify(badOnlyOn))).toThrow(CorruptDataError);
    // スキップした人だけあって時刻が無い・時刻が読めない（5.13）
    for (const skip of [{ skippedAt: null, skippedBy: 'm1' }, { skippedAt: 'x', skippedBy: null }]) {
      const badSkip = { schemaVersion: 7, checklists: [validDto(), { ...validDto(), id: 'x', items: [{ ...validDto().items[0], ...skip }] }] };
      expect(() => serializer.deserialize(JSON.stringify(badSkip))).toThrow(CorruptDataError);
    }
    const badSortOrder = { schemaVersion: 7, checklists: [validDto(), { ...validDto(), id: 'x', sortOrder: 'last' }] };
    expect(() => serializer.deserialize(JSON.stringify(badSortOrder))).toThrow(CorruptDataError);
    const dup = { schemaVersion: 7, checklists: [validDto(), validDto()] };
    expect(() => serializer.deserialize(JSON.stringify(dup))).toThrow(CorruptDataError);
  });
});
