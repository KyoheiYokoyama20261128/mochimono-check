import { ValidationError } from '../checklist/errors';
import type { LocalDate } from '../shared/LocalDate';
import type { DayLabel } from './targetDate';

/** 誕生日（design-advice.md 5.3b、Q-A46）。年は持たない（年齢は出さない） */
export interface Birthday {
  /** 呼び方のまま（例「さくらちゃん」）。前後の空白を除いて1〜20文字 */
  readonly name: string;
  readonly month: number;
  readonly day: number;
}

export const BIRTHDAY_NAME_MAX_LENGTH = 20;
export const BIRTHDAYS_MAX = 10;

/** 月ごとの日数（2月は 29 日まで登録できる） */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** 1件を検証してそろえる（名前の前後の空白を除く）。不正なら ValidationError */
export function normalizeBirthday(b: Birthday): Birthday {
  if (typeof b !== 'object' || b === null || typeof b.name !== 'string') {
    throw new ValidationError('誕生日の指定が不正です', 'birthdays');
  }
  const name = b.name.trim();
  if (name.length === 0) throw new ValidationError('名前を入力してください', 'birthdayName');
  if ([...name].length > BIRTHDAY_NAME_MAX_LENGTH) {
    throw new ValidationError(`名前は${BIRTHDAY_NAME_MAX_LENGTH}文字までです`, 'birthdayName');
  }
  const { month, day } = b;
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > (DAYS_IN_MONTH[month - 1] ?? 0)) {
    throw new ValidationError('誕生日の日付が正しくありません', 'birthdayDate');
  }
  return Object.freeze({ name, month, day });
}

/** 一覧を検証してそろえる（上限 BIRTHDAYS_MAX 人）。値の無い古い設定は空 */
export function normalizeBirthdays(list: readonly Birthday[] | undefined | null): readonly Birthday[] {
  if (list === undefined || list === null) return Object.freeze([]);
  if (!Array.isArray(list)) throw new ValidationError('誕生日の指定が不正です', 'birthdays');
  if (list.length > BIRTHDAYS_MAX) throw new ValidationError(`誕生日は${BIRTHDAYS_MAX}人までです`, 'birthdays');
  return Object.freeze(list.map(normalizeBirthday));
}

/** その日に祝う人の名前（登録の順）。2/29 生まれは、うるう年でない年は 2/28 に祝う */
export function birthdaysOn(list: readonly Birthday[], date: LocalDate): string[] {
  const leapDayOnFeb28 = date.month === 2 && date.day === 28 && !isLeapYear(date.year);
  return list
    .filter((b) => (b.month === date.month && b.day === date.day) || (leapDayOnFeb28 && b.month === 2 && b.day === 29))
    .map((b) => b.name);
}

/**
 * シートに出す一行。今日なら「さくらちゃん おたんじょうび おめでとう！」、明日（とお休み明け）なら
 * 「あしたは さくらちゃんの おたんじょうび！」。何人かいれば「さくらちゃんと たろうくん」。名前が無ければ null
 */
export function birthdayMessage(names: readonly string[], dayLabel: DayLabel): string | null {
  if (names.length === 0) return null;
  const who = names.join('と ');
  return dayLabel === 'today' ? `${who} おたんじょうび おめでとう！` : `あしたは ${who}の おたんじょうび！`;
}
