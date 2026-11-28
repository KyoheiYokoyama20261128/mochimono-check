import { ValidationError } from './errors';

/** リスト名・持ち物名の最大文字数 */
export const NAME_MAX_LENGTH = 30;
/** 数量の下限・上限 */
export const QUANTITY_MIN = 1;
export const QUANTITY_MAX = 99;

/** 前後の空白を除いた名前を返す。1〜30文字（コードポイント単位）でなければ ValidationError */
export function normalizeName(name: unknown, label: string): string {
  if (typeof name !== 'string') throw new ValidationError(`${label}を入力してください`, 'name');
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new ValidationError(`${label}を入力してください`, 'name');
  if ([...trimmed].length > NAME_MAX_LENGTH) {
    throw new ValidationError(`${label}は${NAME_MAX_LENGTH}文字以内にしてください`, 'name');
  }
  return trimmed;
}

/** 数量が 1〜99 の整数でなければ ValidationError */
export function validateQuantity(quantity: unknown): number {
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < QUANTITY_MIN ||
    quantity > QUANTITY_MAX
  ) {
    throw new ValidationError(`数量は${QUANTITY_MIN}〜${QUANTITY_MAX}の整数にしてください`, 'quantity');
  }
  return quantity;
}

export function validateId(id: unknown): string {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new ValidationError('ID が不正です', 'id');
  }
  return id;
}

export function validateSortOrder(sortOrder: unknown): number {
  if (typeof sortOrder !== 'number' || !Number.isFinite(sortOrder)) {
    throw new ValidationError('並び順が不正です', 'sortOrder');
  }
  return sortOrder;
}

/** Date を検証してミリ秒に変換する */
export function toTime(date: unknown, field: string): number {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new ValidationError('日時が不正です', field);
  }
  return date.getTime();
}

export function toTimeOrNull(date: unknown, field: string): number | null {
  return date === null ? null : toTime(date, field);
}
