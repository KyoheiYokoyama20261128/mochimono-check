import { LocalDate } from './LocalDate';

/**
 * 祝日の一覧（holidays-jp などの外部の一覧から作る。Q-A44）。一覧に入っている年だけを「含む年」とし、
 * その年は一覧を正とする（特例の年・法改正に追従できる）。含まない年は計算で判定する
 */
export class HolidayTable {
  private constructor(
    private readonly dates: ReadonlySet<string>,
    private readonly years: ReadonlySet<number>,
  ) {
    Object.freeze(this);
  }

  /** 祝日の日付の並びから作る。日付が1つも無ければ、どの年も含まない */
  static of(dates: Iterable<LocalDate>): HolidayTable {
    const list = [...dates];
    return new HolidayTable(new Set(list.map((d) => d.toString())), new Set(list.map((d) => d.year)));
  }

  /** この年の一覧を持っているか */
  covers(year: number): boolean {
    return this.years.has(year);
  }

  /** 一覧で祝日か（含まない年は false） */
  has(date: LocalDate): boolean {
    return this.dates.has(date.toString());
  }
}

/**
 * 日本の祝日（国民の祝日・振替休日・国民の休日）か（design-advice.md Q-A38・Q-A44）。
 * table がその年を含めば一覧で判定する。含まない年・table が null なら、現行の祝日法の決まりで計算する。
 * 計算は一覧（表）を持たず、春分・秋分の日は 1980〜2099 年に使える近似式で求める。
 * 特例の年（2019 年の即位関連、2020・2021 年の五輪による移動）は計算では扱わない（一覧があれば一覧で正しくなる）
 */
export function isJapaneseHoliday(date: LocalDate, table: HolidayTable | null = null): boolean {
  if (table?.covers(date.year)) return table.has(date);
  if (isNamedHoliday(date)) return true;
  // 振替休日: 日曜の祝日の後、最初の祝日でない日
  if (date.dayOfWeek() !== 0) {
    let d = date.plusDays(-1);
    while (isNamedHoliday(d)) {
      if (d.dayOfWeek() === 0) return true;
      d = d.plusDays(-1);
    }
  }
  // 国民の休日: 前日と翌日が祝日の日（日曜を除く）
  return date.dayOfWeek() !== 0 && isNamedHoliday(date.plusDays(-1)) && isNamedHoliday(date.plusDays(1));
}

/** 国民の祝日（名前のある祝日）か */
function isNamedHoliday(date: LocalDate): boolean {
  const { year: y, month: m, day: d } = date;
  const nthMonday = (n: number) => d === nthMondayOf(y, m, n);
  switch (m) {
    case 1:
      return d === 1 || nthMonday(2); // 元日・成人の日
    case 2:
      return d === 11 || d === 23; // 建国記念の日・天皇誕生日
    case 3:
      return d === equinoxDay(y, 20.8431); // 春分の日
    case 4:
      return d === 29; // 昭和の日
    case 5:
      return d === 3 || d === 4 || d === 5; // 憲法記念日・みどりの日・こどもの日
    case 7:
      return nthMonday(3); // 海の日
    case 8:
      return d === 11; // 山の日
    case 9:
      return nthMonday(3) || d === equinoxDay(y, 23.2488); // 敬老の日・秋分の日
    case 10:
      return nthMonday(2); // スポーツの日
    case 11:
      return d === 3 || d === 23; // 文化の日・勤労感謝の日
    default:
      return false;
  }
}

/** その月の第 n 月曜日の日 */
function nthMondayOf(year: number, month: number, n: number): number {
  const first = LocalDate.of(year, month, 1).dayOfWeek();
  const firstMonday = 1 + ((8 - first) % 7);
  return firstMonday + (n - 1) * 7;
}

/** 春分・秋分の日（1980〜2099 年の近似式） */
function equinoxDay(year: number, base: number): number {
  const t = year - 1980;
  return Math.floor(base + 0.242194 * t - Math.floor(t / 4));
}
