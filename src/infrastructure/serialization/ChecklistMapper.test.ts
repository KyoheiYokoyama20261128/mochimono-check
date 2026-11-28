import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import type { ChecklistDtoV1, StorageRootV1 } from './ChecklistDto';
import { ChecklistMapper } from './ChecklistMapper';
import { CorruptDataError, UnsupportedSchemaVersionError } from './errors';
import { JsonChecklistSerializer } from './JsonChecklistSerializer';

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);

function sample(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: at(0) })
    .addItem({ id: 'i1', name: '着替え', quantity: 3 }, at(1))
    .addItem({ id: 'i2', name: '連絡帳', quantity: 1 }, at(2))
    .toggleItem('i1', at(3))
    .reset(at(4))
    .toggleItem('i2', at(5))
    .moveItem('i2', 0, at(6));
}

function validDto(): ChecklistDtoV1 {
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
    ['持ち物 ID の重複', (d) => ({ ...d, items: [d.items[0], d.items[0]] })],
  ];

  it.each(corrupt)('壊れたデータ（%s）は CorruptDataError', (_label, breakIt) => {
    const raw = breakIt(validDto() as unknown as Record<string, unknown> & { items: Record<string, unknown>[] });
    expect(() => ChecklistMapper.fromDto(raw)).toThrow(CorruptDataError);
  });
});

describe('ChecklistMapper.toStorageRoot / rawChecklistsFromRoot', () => {
  it('schemaVersion 1 の root を作る（exportedAt は指定時のみ）', () => {
    const root = ChecklistMapper.toStorageRoot([sample()]);
    expect(root.schemaVersion).toBe(1);
    expect('exportedAt' in root).toBe(false);
    expect(root.checklists).toHaveLength(1);
    expect(ChecklistMapper.toStorageRoot([], at(10)).exportedAt).toBe('2026-11-28T07:10:00.000Z');
  });

  it('root から各リストの DTO を取り出す', () => {
    const root: StorageRootV1 = { schemaVersion: 1, checklists: [validDto()] };
    expect(ChecklistMapper.rawChecklistsFromRoot(root)).toEqual([validDto()]);
  });

  it('root が不正なら CorruptDataError', () => {
    expect(() => ChecklistMapper.rawChecklistsFromRoot(null)).toThrow(CorruptDataError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ checklists: [] })).toThrow(UnsupportedSchemaVersionError);
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 99, checklists: [] })).toThrow(
      UnsupportedSchemaVersionError,
    );
    expect(() => ChecklistMapper.rawChecklistsFromRoot({ schemaVersion: 1, checklists: {} })).toThrow(CorruptDataError);
  });
});

describe('JsonChecklistSerializer', () => {
  const serializer = new JsonChecklistSerializer();

  it('serialize → deserialize で同じ内容に戻る', () => {
    const lists = [sample(), Checklist.create({ id: 'c2', name: '旅行', now: at(9) })];
    const json = serializer.serialize(lists, at(10));
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 1, exportedAt: '2026-11-28T07:10:00.000Z' });
    expect(serializer.deserialize(json).map((c) => c.toSnapshot())).toEqual(lists.map((c) => c.toSnapshot()));
  });

  it('不正な JSON・1件でも不正なリスト・リスト ID の重複は CorruptDataError', () => {
    expect(() => serializer.deserialize('{')).toThrow(CorruptDataError);
    const bad = { schemaVersion: 1, checklists: [validDto(), { ...validDto(), id: 'x', name: '' }] };
    expect(() => serializer.deserialize(JSON.stringify(bad))).toThrow(CorruptDataError);
    const dup = { schemaVersion: 1, checklists: [validDto(), validDto()] };
    expect(() => serializer.deserialize(JSON.stringify(dup))).toThrow(CorruptDataError);
  });
});
