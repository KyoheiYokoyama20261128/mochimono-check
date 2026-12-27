import { describe, expect, it } from 'vitest';
import { isNotReadyTime } from '../../domain/notification/NotificationSettings';
import { LocalDate } from '../../domain/shared/LocalDate';
import { breakText, NOT_READY_TIME_OPTIONS, notifyDaysHint } from './notificationTimes';

describe('NOT_READY_TIME_OPTIONS', () => {
  it('6:00〜23:30 の30分刻みで、どれも保存できる時刻', () => {
    expect(NOT_READY_TIME_OPTIONS[0]).toBe('06:00');
    expect(NOT_READY_TIME_OPTIONS.at(-1)).toBe('23:30');
    expect(NOT_READY_TIME_OPTIONS).toContain('20:30');
    expect(NOT_READY_TIME_OPTIONS.every(isNotReadyTime)).toBe(true);
  });
});

describe('notifyDaysHint（通知が届く日。design.md 5.17・Q30）', () => {
  const base = {
    notReady: true,
    time: '20:30',
    arrival: [0, 1, 2, 3, 4] as const,
    dayBefore: true,
    hasWeekdays: true,
    hasWeekend: false,
    holidays: false,
    weekendIsDayOff: true,
  };
  const texts = (input: Parameters<typeof notifyDaysHint>[0]) => notifyDaysHint(input).map((l) => l.text);

  it('平日に持って行くリスト（月〜金・20:30）は、日〜木の夜に届く', () => {
    expect(texts(base)).toEqual(['通知が届くのは 日〜木 の 20:30 です（次の日の分）。', '祝日は、曜日にかかわらず［祝日］で決まります。']);
  });

  it('朝の時刻ならその日の分。祝日がオンなら届く日も出す', () => {
    expect(texts({ ...base, time: '07:00', arrival: [1, 2, 3, 4, 5], dayBefore: false, holidays: true, weekendIsDayOff: false })).toEqual([
      '通知が届くのは 月〜金 の 07:00 です（その日の分）。',
      '祝日の分は、祝日の当日に届きます。',
      '祝日は、曜日にかかわらず［祝日］で決まります。',
    ]);
    expect(texts({ ...base, hasWeekdays: false, arrival: [], holidays: true, weekendIsDayOff: false })).toEqual([
      '祝日の分は、祝日の前の日に届きます。',
      '祝日は、曜日にかかわらず［祝日］で決まります。',
    ]);
  });

  it('「土日祝日はお休みの日とみなす」のリストで土日・祝日を選んでいたら、届かない日があることを出す', () => {
    const lines = texts({ ...base, arrival: [5, 6], hasWeekend: true });
    expect(lines[0]).toBe('通知が届くのは 金・土 の 20:30 です（次の日の分）。');
    expect(lines.at(-1)).toContain('土日・祝日の分は、その日の情報か今回だけの持ち物があるときだけ届きます');
    expect(texts({ ...base, arrival: [5, 6], hasWeekend: true, weekendIsDayOff: false }).join('')).not.toContain('お休みの日');
  });

  it('どの日も選んでいなければ届かないと出す（目立たせる）。種類がオフならそう出す', () => {
    expect(notifyDaysHint({ ...base, hasWeekdays: false, arrival: [] })).toEqual([
      { text: 'どの日も選んでいないので、このリストの「準備がまだ」は届きません。', warning: true },
    ]);
    expect(texts({ ...base, notReady: false })).toEqual(['「準備がまだ」の通知はオフです（下の「通知の種類」で切り替えます）。']);
  });
});

describe('breakText（お休みの期間。design.md 5.17・Q34）', () => {
  it('今年の日は月日だけ、違う年は年も出す。1日だけなら1つ', () => {
    const today = LocalDate.of(2027, 7, 1);
    expect(breakText({ from: LocalDate.of(2027, 7, 21), to: LocalDate.of(2027, 8, 31) }, today)).toBe('7/21(水)〜8/31(火)');
    expect(breakText({ from: LocalDate.of(2027, 12, 25), to: LocalDate.of(2028, 1, 7) }, today)).toBe('12/25(土)〜2028年1/7(金)');
    expect(breakText({ from: LocalDate.of(2028, 7, 21), to: LocalDate.of(2028, 8, 31) }, today)).toBe('2028年7/21(金)〜8/31(木)');
    expect(breakText({ from: LocalDate.of(2027, 8, 6), to: LocalDate.of(2027, 8, 6) }, today)).toBe('8/6(金)');
  });
});
