import type { LocalDate } from '../shared/LocalDate';

/** 空模様に重ねる季節の飾り（design-advice.md 5.3b、Q-A46・Q-A51） */
export type SeasonalDecoration =
  | 'newYear'
  | 'snowman'
  | 'setsubun'
  | 'hinamatsuri'
  | 'sakura'
  | 'koinobori'
  | 'rainySeason'
  | 'tanabata'
  | 'summer'
  | 'halloween'
  | 'autumnLeaves'
  | 'christmas';

/** 月日（年によらない） */
export interface MonthDay {
  readonly month: number;
  readonly day: number;
}

export interface SeasonalPeriod {
  readonly decoration: SeasonalDecoration;
  /** 初日（含む） */
  readonly from: MonthDay;
  /** 最終日（含む）。年をまたぐ期間は作らない */
  readonly to: MonthDay;
}

/** 飾りを出す期間（重ならない。同じ飾りを2つの期間に出すこともある。design-advice.md 5.3b の表） */
export const SEASONAL_PERIODS: readonly SeasonalPeriod[] = Object.freeze([
  { decoration: 'newYear', from: { month: 1, day: 1 }, to: { month: 1, day: 7 } },
  // 雪だるまは節分をはさんで1月・2月（2/29 まで書けば、うるう年でない年は 2/28 まで）
  { decoration: 'snowman', from: { month: 1, day: 8 }, to: { month: 1, day: 31 } },
  { decoration: 'setsubun', from: { month: 2, day: 1 }, to: { month: 2, day: 3 } },
  { decoration: 'snowman', from: { month: 2, day: 4 }, to: { month: 2, day: 29 } },
  { decoration: 'hinamatsuri', from: { month: 3, day: 1 }, to: { month: 3, day: 3 } },
  { decoration: 'sakura', from: { month: 3, day: 25 }, to: { month: 4, day: 10 } },
  { decoration: 'koinobori', from: { month: 4, day: 20 }, to: { month: 5, day: 5 } },
  { decoration: 'rainySeason', from: { month: 6, day: 1 }, to: { month: 6, day: 30 } },
  { decoration: 'tanabata', from: { month: 7, day: 1 }, to: { month: 7, day: 7 } },
  { decoration: 'summer', from: { month: 7, day: 8 }, to: { month: 8, day: 31 } },
  { decoration: 'halloween', from: { month: 10, day: 25 }, to: { month: 10, day: 31 } },
  { decoration: 'autumnLeaves', from: { month: 11, day: 1 }, to: { month: 11, day: 30 } },
  { decoration: 'christmas', from: { month: 12, day: 1 }, to: { month: 12, day: 25 } },
]);

const order = (md: MonthDay) => md.month * 100 + md.day;

/** その日に出す季節の飾り。どの期間でもなければ null */
export function seasonalDecorationOf(
  date: LocalDate,
  periods: readonly SeasonalPeriod[] = SEASONAL_PERIODS,
): SeasonalDecoration | null {
  const d = order(date);
  return periods.find((p) => order(p.from) <= d && d <= order(p.to))?.decoration ?? null;
}

const LABELS: Record<SeasonalDecoration, string> = {
  newYear: 'お正月',
  snowman: '雪だるま',
  setsubun: '節分',
  hinamatsuri: 'ひなまつり',
  sakura: '桜',
  koinobori: 'こいのぼり',
  rainySeason: '梅雨',
  tanabata: '七夕',
  summer: 'ひまわりと花火',
  halloween: 'ハロウィン',
  autumnLeaves: '落ち葉',
  christmas: 'クリスマス',
};

/** 読み上げの名前（「季節の飾り：こいのぼり」に使う） */
export function seasonalDecorationLabel(decoration: SeasonalDecoration): string {
  return LABELS[decoration];
}
