import { LocalDate } from '../../domain/shared/LocalDate';
import { CorruptDataError } from './errors';

/**
 * 未検証の JSON（localStorage・バックアップ・Supabase の行）から値を取り出す補助関数。
 * 形式が違えば CorruptDataError（path はエラーメッセージ用）。
 */

// ISO 8601（タイムゾーン必須）。保存時は toISOString() の UTC 形式で書く。
// PostgREST の timestamptz（2026-11-28T07:30:00.123+00:00）もこの形式で読める
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requireString(obj: Record<string, unknown>, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== 'string') throw new CorruptDataError(`${path}.${key} が文字列ではありません`);
  return value;
}

export function requireNumber(obj: Record<string, unknown>, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CorruptDataError(`${path}.${key} が数値ではありません`);
  }
  return value;
}

export function parseDate(obj: Record<string, unknown>, key: string, path: string): Date {
  const value = requireString(obj, key, path);
  const date = new Date(value);
  if (!ISO_DATE_TIME.test(value) || Number.isNaN(date.getTime())) {
    throw new CorruptDataError(`${path}.${key} が日時（ISO 8601）ではありません`);
  }
  return date;
}

/** キーは必須で、値は null か日時 */
export function parseDateOrNull(obj: Record<string, unknown>, key: string, path: string): Date | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  return obj[key] === null ? null : parseDate(obj, key, path);
}

/** キーは必須で、値は null か文字列 */
export function requireStringOrNull(obj: Record<string, unknown>, key: string, path: string): string | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  return obj[key] === null ? null : requireString(obj, key, path);
}

/** キーは必須で、値は null か年月日 "YYYY-MM-DD"（存在しない日付も不正） */
export function parseLocalDateOrNull(obj: Record<string, unknown>, key: string, path: string): LocalDate | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  if (obj[key] === null) return null;
  const value = requireString(obj, key, path);
  try {
    return LocalDate.parse(value);
  } catch (e) {
    throw new CorruptDataError(`${path}.${key} が年月日（YYYY-MM-DD）ではありません`, { cause: e });
  }
}

/** キーは必須で、値は null か数値の配列（範囲などの検証はドメインで行う） */
export function requireNumberArrayOrNull(obj: Record<string, unknown>, key: string, path: string): number[] | null {
  if (!(key in obj)) throw new CorruptDataError(`${path}.${key} がありません`);
  const value = obj[key];
  if (value === null) return null;
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new CorruptDataError(`${path}.${key} が数値の配列ではありません`);
  }
  return [...(value as number[])];
}
