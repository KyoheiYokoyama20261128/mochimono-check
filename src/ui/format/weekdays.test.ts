import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { Item } from '../../domain/checklist/Item';
import {
  checklistTargetDay,
  noItemsOnDayText,
  notNeededText,
  onlyOnHint,
  scheduleMark,
  WEEKDAY_CHOICES,
  weekdaysMark,
} from './weekdays';

describe('weekdaysMark（design.md 5.9）', () => {
  it.each([
    [[1], '月曜'],
    [[0], '日曜'],
    [[6], '土曜'],
    [[1, 2, 3, 4, 5], '平日'],
    [[0, 6], '土日'],
    [[1, 4], '月・木'],
    [[0, 1], '月・日'],
    [[0, 3, 5], '水・金・日'],
    [[1, 2, 3, 4, 5, 6], '月・火・水・木・金・土'],
  ] as const)('%j は「%s」', (weekdays, text) => {
    expect(weekdaysMark(weekdays)).toBe(text);
  });
});

describe('WEEKDAY_CHOICES', () => {
  it('月曜始まりの7つ', () => {
    expect(WEEKDAY_CHOICES.map((c) => c.label).join('')).toBe('月火水木金土日');
    expect(WEEKDAY_CHOICES.map((c) => c.value)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
});

// テストは TZ=Asia/Tokyo で実行される
describe('checklistTargetDay', () => {
  it('11:59 までは今日、12:00 からは明日（お休みの日も飛ばさない）', () => {
    // 2026-12-05 は土曜
    expect(checklistTargetDay(new Date(2026, 11, 5, 11, 59))).toEqual({ date: LocalDate.of(2026, 12, 5), dayLabel: 'today' });
    expect(checklistTargetDay(new Date(2026, 11, 5, 12, 0))).toEqual({ date: LocalDate.of(2026, 12, 6), dayLabel: 'tomorrow' });
    expect(checklistTargetDay(new Date(2026, 11, 6, 0, 0))).toEqual({ date: LocalDate.of(2026, 12, 6), dayLabel: 'today' });
  });
});

describe('文言', () => {
  it('notNeededText / noItemsOnDayText', () => {
    expect(notNeededText('tomorrow')).toBe('（明日は使いません）');
    expect(notNeededText('today')).toBe('（今日は使いません）');
    expect(noItemsOnDayText('tomorrow')).toBe('明日は持ち物なし');
    expect(noItemsOnDayText('today')).toBe('今日は持ち物なし');
  });
});

describe('scheduleMark / onlyOnHint（design.md 5.10）', () => {
  const t = new Date('2026-12-05T03:00:00Z');
  const item = (params: { weekdays?: number[]; onlyOn?: LocalDate }) =>
    Item.create({ id: 'i', name: 'a', sortOrder: 1, ...params }, t);
  const day = LocalDate.of(2026, 12, 10);

  it('毎日は null、曜日は曜日の印、日付は「12/10(木)」、対象日より前は「・終了」', () => {
    expect(scheduleMark(item({}), day)).toBeNull();
    expect(scheduleMark(item({ weekdays: [1] }), day)).toBe('月曜');
    expect(scheduleMark(item({ onlyOn: LocalDate.of(2026, 12, 10) }), day)).toBe('12/10(木)');
    expect(scheduleMark(item({ onlyOn: LocalDate.of(2026, 12, 12) }), day)).toBe('12/12(土)');
    expect(scheduleMark(item({ onlyOn: LocalDate.of(2026, 12, 9) }), day)).toBe('12/9(水)・終了');
  });

  it('D2 の日付の説明', () => {
    expect(onlyOnHint(LocalDate.of(2026, 12, 10))).toBe('12/10(木) だけ使います。過ぎたら次のリセットで消えます');
  });
});
