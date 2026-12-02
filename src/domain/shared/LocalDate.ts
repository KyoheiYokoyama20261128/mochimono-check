const MS_PER_DAY = 24 * 60 * 60 * 1000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * 端末ローカルのタイムゾーンでの「年月日」を表す値オブジェクト。
 * 最終チェック日時を「今日／昨日／日付」で表示するときの判定に使う。
 */
export class LocalDate {
  private constructor(
    /** 西暦年 */
    readonly year: number,
    /** 月（1〜12） */
    readonly month: number,
    /** 日（1〜31） */
    readonly day: number,
  ) {}

  /** 年月日から作る。存在しない日付なら RangeError */
  static of(year: number, month: number, day: number): LocalDate {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
      throw new RangeError(`Invalid date: ${year}-${month}-${day}`);
    }
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
      throw new RangeError(`Invalid date: ${year}-${month}-${day}`);
    }
    return new LocalDate(year, month, day);
  }

  /** 日時を端末ローカルのタイムゾーンで年月日に変換する */
  static fromDate(date: Date): LocalDate {
    if (Number.isNaN(date.getTime())) throw new RangeError('Invalid Date');
    return new LocalDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }

  /** "YYYY-MM-DD" から作る。形式が違う・存在しない日付なら RangeError */
  static parse(text: string): LocalDate {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) throw new RangeError(`Invalid date: ${text}`);
    return LocalDate.of(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  /** n 日後（負なら前）の日付 */
  plusDays(n: number): LocalDate {
    const d = new Date(this.epochDay() + n * MS_PER_DAY);
    return new LocalDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  /** 曜日（0=日曜〜6=土曜） */
  dayOfWeek(): number {
    return new Date(this.epochDay()).getUTCDay();
  }

  /** 土曜か日曜 */
  isWeekend(): boolean {
    const w = this.dayOfWeek();
    return w === 0 || w === 6;
  }

  /** 比較（this が前なら負、同じなら 0、後なら正） */
  compareTo(other: LocalDate): number {
    return this.epochDay() - other.epochDay();
  }

  equals(other: LocalDate): boolean {
    return this.year === other.year && this.month === other.month && this.day === other.day;
  }

  /**
   * `this` から `other` までの日数（`other - this`）。
   * 例: `LocalDate.fromDate(checkedAt).daysBetween(LocalDate.fromDate(now)) === 1` なら「昨日」。
   */
  daysBetween(other: LocalDate): number {
    return Math.round((other.epochDay() - this.epochDay()) / MS_PER_DAY);
  }

  /** "YYYY-MM-DD" */
  toString(): string {
    const mm = String(this.month).padStart(2, '0');
    const dd = String(this.day).padStart(2, '0');
    return `${String(this.year).padStart(4, '0')}-${mm}-${dd}`;
  }

  // 年月日を UTC の暦として数えるので夏時間の影響を受けない
  private epochDay(): number {
    return Date.UTC(this.year, this.month - 1, this.day);
  }
}
