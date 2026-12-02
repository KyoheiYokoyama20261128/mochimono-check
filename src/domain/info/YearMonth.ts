import { ValidationError } from '../checklist/errors';
import { LocalDate } from '../shared/LocalDate';

/** 期間の最大の月数 */
export const YEAR_MONTH_RANGE_MAX_MONTHS = 12;

/** 年月（値オブジェクト）。"YYYY-MM" で保存する */
export class YearMonth {
  private constructor(
    readonly year: number,
    /** 1〜12 */
    readonly month: number,
  ) {
    Object.freeze(this);
  }

  static of(year: number, month: number): YearMonth {
    if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new ValidationError('年月が不正です', 'yearMonth');
    }
    return new YearMonth(year, month);
  }

  /** "YYYY-MM" から作る。形式が違えば ValidationError */
  static parse(text: string): YearMonth {
    const m = /^(\d{4})-(\d{2})$/.exec(text);
    if (!m) throw new ValidationError('年月が不正です', 'yearMonth');
    return YearMonth.of(Number(m[1]), Number(m[2]));
  }

  static fromDate(date: LocalDate): YearMonth {
    return new YearMonth(date.year, date.month);
  }

  /** n か月後（負なら前） */
  plusMonths(n: number): YearMonth {
    const index = this.index() + n;
    return YearMonth.of(Math.floor(index / 12), (index % 12) + 1);
  }

  compareTo(other: YearMonth): number {
    return this.index() - other.index();
  }

  equals(other: YearMonth): boolean {
    return this.year === other.year && this.month === other.month;
  }

  /** this から other までの月数（other - this） */
  monthsUntil(other: YearMonth): number {
    return other.index() - this.index();
  }

  /** "YYYY-MM" */
  toString(): string {
    return `${String(this.year).padStart(4, '0')}-${String(this.month).padStart(2, '0')}`;
  }

  private index(): number {
    return this.year * 12 + (this.month - 1);
  }
}

/**
 * 年月の範囲（from〜to、両端を含む。最大12か月）。資料の対象期間（design-advice.md 1.1）
 */
export class YearMonthRange {
  private constructor(
    readonly from: YearMonth,
    readonly to: YearMonth,
  ) {
    Object.freeze(this);
  }

  static of(from: YearMonth, to: YearMonth): YearMonthRange {
    if (from.compareTo(to) > 0) throw new ValidationError('対象期間の始まりが終わりより後です', 'period');
    if (from.monthsUntil(to) + 1 > YEAR_MONTH_RANGE_MAX_MONTHS) {
      throw new ValidationError(`対象期間は${YEAR_MONTH_RANGE_MAX_MONTHS}か月以内にしてください`, 'period');
    }
    return new YearMonthRange(from, to);
  }

  /** 1か月だけの期間 */
  static month(ym: YearMonth): YearMonthRange {
    return new YearMonthRange(ym, ym);
  }

  /** 年度（startYear年4月〜翌年3月） */
  static fiscalYear(startYear: number): YearMonthRange {
    return YearMonthRange.of(YearMonth.of(startYear, 4), YearMonth.of(startYear + 1, 3));
  }

  /** date を含む年度（1〜3月なら前の年の4月から） */
  static fiscalYearOf(date: LocalDate): YearMonthRange {
    return YearMonthRange.fiscalYear(date.month >= 4 ? date.year : date.year - 1);
  }

  /** 月数 */
  get months(): number {
    return this.from.monthsUntil(this.to) + 1;
  }

  contains(value: LocalDate | YearMonth): boolean {
    const ym = value instanceof YearMonth ? value : YearMonth.fromDate(value);
    return this.from.compareTo(ym) <= 0 && ym.compareTo(this.to) <= 0;
  }

  /** 期間に入る年月の一覧（古い順） */
  yearMonths(): YearMonth[] {
    return Array.from({ length: this.months }, (_, i) => this.from.plusMonths(i));
  }

  /**
   * 期間の中にある「month月day日」の日付。年度をまたぐ年間予定でも年を間違えない。
   * 期間に入らない月・存在しない日付（2/30 など）は null
   */
  resolveDate(month: number, day: number): LocalDate | null {
    const ym = this.yearMonths().find((x) => x.month === month);
    if (ym === undefined) return null;
    try {
      return LocalDate.of(ym.year, month, day);
    } catch {
      return null;
    }
  }

  equals(other: YearMonthRange): boolean {
    return this.from.equals(other.from) && this.to.equals(other.to);
  }
}
