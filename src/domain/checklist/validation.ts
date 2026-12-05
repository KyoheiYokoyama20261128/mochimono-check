import { LocalDate } from '../shared/LocalDate';
import { ValidationError } from './errors';

/** リスト名・持ち物名の最大文字数 */
export const NAME_MAX_LENGTH = 30;
/** 数量の下限・上限 */
export const QUANTITY_MIN = 1;
export const QUANTITY_MAX = 99;

/**
 * 前後の空白を除いた名前を返す。1〜maxLength 文字（コードポイント単位）でなければ ValidationError。
 * 既定はリスト名・持ち物名（30文字、field: 'name'）。表示名（9.6）は maxLength・field を変えて使う
 */
export function normalizeName(
  name: unknown,
  label: string,
  maxLength: number = NAME_MAX_LENGTH,
  field: string = 'name',
): string {
  if (typeof name !== 'string') throw new ValidationError(`${label}を入力してください`, field);
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new ValidationError(`${label}を入力してください`, field);
  if ([...trimmed].length > maxLength) {
    throw new ValidationError(`${label}は${maxLength}文字以内にしてください`, field);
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

/** 持ち物アイコンの ID の形式（英小文字・数字・ハイフンの1〜40文字。design.md 5.7） */
export const ITEM_ICON_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

/**
 * 持ち物アイコンの ID（null か ITEM_ICON_ID_PATTERN に合う文字列）を検証する。
 * 一覧にあるかは見ない（新しい版で足したアイコンを古い版でも消さずに残すため）
 */
export function validateIconIdOrNull(icon: unknown): string | null {
  if (icon === null) return null;
  if (typeof icon !== 'string' || !ITEM_ICON_ID_PATTERN.test(icon)) {
    throw new ValidationError('アイコンが不正です', 'icon');
  }
  return icon;
}

/** 曜日（0=日〜6=土。LocalDate.dayOfWeek() と同じ。design.md 5.9） */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * 持ち物を使う曜日を検証・正規化する（design.md 5.9）。null は毎日。
 * null・空配列・7曜日全部 → null（毎日）、重複は1つに、昇順に並べる。
 * 0〜6 の整数以外が入っている・配列でなければ ValidationError
 */
export function normalizeWeekdays(value: unknown): readonly Weekday[] | null {
  if (value === null) return null;
  if (!Array.isArray(value)) throw new ValidationError('曜日が不正です', 'weekdays');
  const days = new Set<Weekday>();
  for (const v of value as unknown[]) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 6) {
      throw new ValidationError('曜日が不正です', 'weekdays');
    }
    days.add(v as Weekday);
  }
  if (days.size === 0 || days.size === 7) return null;
  return Object.freeze([...days].sort((a, b) => a - b));
}

/** 曜日の並びが同じか（どちらも normalizeWeekdays 済み） */
export function sameWeekdays(a: readonly Weekday[] | null, b: readonly Weekday[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((d, i) => d === b[i]);
}

/** 今回だけの持ち物の日付（design.md 5.10）を検証する。null は今回だけでない。LocalDate 以外は ValidationError */
export function validateOnlyOnOrNull(value: unknown): LocalDate | null {
  if (value === null) return null;
  if (!(value instanceof LocalDate)) throw new ValidationError('日付が不正です', 'onlyOn');
  return value;
}

/** 使う日（曜日と日付）の組み合わせを検証する。両方が指定されていたら ValidationError（design.md 5.10） */
export function validateSchedule(weekdays: readonly Weekday[] | null, onlyOn: LocalDate | null): void {
  if (weekdays !== null && onlyOn !== null) {
    throw new ValidationError('曜日と日付は同時に指定できません', 'onlyOn');
  }
}

/** 日付（null 可）が同じか */
export function sameLocalDate(a: LocalDate | null, b: LocalDate | null): boolean {
  if (a === null || b === null) return a === b;
  return a.equals(b);
}

/** 「誰が」の ID（null か空でない文字列）を検証する */
export function validateMemberIdOrNull(id: unknown, field: string): string | null {
  if (id === null) return null;
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new ValidationError('メンバーの ID が不正です', field);
  }
  return id;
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
