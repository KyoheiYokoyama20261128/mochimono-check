import { Checklist } from '../../domain/checklist/Checklist';
import type { ItemSnapshot } from '../../domain/checklist/Item';
import type { ChecklistDto, ItemDto, StorageRoot } from './ChecklistDto';
import { CorruptDataError } from './errors';
import { CURRENT_SCHEMA_VERSION, migrate } from './migrations';

// ISO 8601（タイムゾーン必須）。保存時は toISOString() の UTC 形式で書く
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(obj: Record<string, unknown>, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== 'string') throw new CorruptDataError(`${path}.${key} が文字列ではありません`);
  return value;
}

function requireNumber(obj: Record<string, unknown>, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CorruptDataError(`${path}.${key} が数値ではありません`);
  }
  return value;
}

function parseDate(obj: Record<string, unknown>, key: string, path: string): Date {
  const value = requireString(obj, key, path);
  const date = new Date(value);
  if (!ISO_DATE_TIME.test(value) || Number.isNaN(date.getTime())) {
    throw new CorruptDataError(`${path}.${key} が日時（ISO 8601）ではありません`);
  }
  return date;
}

function parseDateOrNull(obj: Record<string, unknown>, key: string, path: string): Date | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  return obj[key] === null ? null : parseDate(obj, key, path);
}

function requireStringOrNull(obj: Record<string, unknown>, key: string, path: string): string | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  return obj[key] === null ? null : requireString(obj, key, path);
}

function itemFromDto(raw: unknown, path: string): ItemSnapshot {
  if (!isRecord(raw)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return {
    id: requireString(raw, 'id', path),
    name: requireString(raw, 'name', path),
    quantity: requireNumber(raw, 'quantity', path),
    sortOrder: requireNumber(raw, 'sortOrder', path),
    checkedAt: parseDateOrNull(raw, 'checkedAt', path),
    checkedBy: requireStringOrNull(raw, 'checkedBy', path),
    createdAt: parseDate(raw, 'createdAt', path),
    updatedAt: parseDate(raw, 'updatedAt', path),
  };
}

/** DTO ⇔ ドメインの変換。localStorage とバックアップで共用する */
export const ChecklistMapper = {
  toDto(checklist: Checklist): ChecklistDto {
    const s = checklist.toSnapshot();
    return {
      id: s.id,
      name: s.name,
      lastResetAt: s.lastResetAt?.toISOString() ?? null,
      lastResetBy: s.lastResetBy,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      items: s.items.map(
        (i): ItemDto => ({
          id: i.id,
          name: i.name,
          quantity: i.quantity,
          sortOrder: i.sortOrder,
          checkedAt: i.checkedAt?.toISOString() ?? null,
          checkedBy: i.checkedBy,
          createdAt: i.createdAt.toISOString(),
          updatedAt: i.updatedAt.toISOString(),
        }),
      ),
    };
  },

  /** 1リスト分の DTO（未検証）をドメインに変換する。形式・業務ルールのどちらに違反しても CorruptDataError */
  fromDto(raw: unknown, path = 'checklist'): Checklist {
    if (!isRecord(raw)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
    const items = raw.items;
    if (!Array.isArray(items)) throw new CorruptDataError(`${path}.items が配列ではありません`);
    const snapshot = {
      id: requireString(raw, 'id', path),
      name: requireString(raw, 'name', path),
      lastResetAt: parseDateOrNull(raw, 'lastResetAt', path),
      lastResetBy: requireStringOrNull(raw, 'lastResetBy', path),
      createdAt: parseDate(raw, 'createdAt', path),
      updatedAt: parseDate(raw, 'updatedAt', path),
      items: items.map((item, i) => itemFromDto(item, `${path}.items[${i}]`)),
    };
    try {
      return Checklist.restore(snapshot);
    } catch (e) {
      throw new CorruptDataError(`${path} が不正です: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
  },

  /** 保存形式の root を作る。exportedAt はバックアップファイルのみ */
  toStorageRoot(checklists: readonly Checklist[], exportedAt?: Date): StorageRoot {
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      ...(exportedAt !== undefined ? { exportedAt: exportedAt.toISOString() } : {}),
      checklists: checklists.map((c) => ChecklistMapper.toDto(c)),
    };
  },

  /**
   * JSON.parse 済みの root を移行し、各リストの DTO（未検証）を返す。
   * root 自体が不正なら CorruptDataError。各リストの検証は fromDto で行う
   * （localStorage は1件ずつ読み飛ばし、バックアップは1件でも不正なら全体を拒否するため）。
   */
  rawChecklistsFromRoot(raw: unknown): unknown[] {
    const root = migrate(raw);
    if (!Array.isArray(root.checklists)) throw new CorruptDataError('checklists が配列ではありません');
    return root.checklists;
  },
};
