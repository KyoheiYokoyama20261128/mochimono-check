import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { LocalDate } from '../shared/LocalDate';
import { BIRTHDAYS_MAX, birthdayMessage, birthdaysOn, normalizeBirthday, normalizeBirthdays } from './birthdays';

describe('normalizeBirthday（design-advice.md 5.3b）', () => {
  it('名前の前後の空白を除く', () => {
    expect(normalizeBirthday({ name: ' さくらちゃん ', month: 6, day: 15 })).toEqual({ name: 'さくらちゃん', month: 6, day: 15 });
  });

  it('名前は1〜20文字', () => {
    expect(() => normalizeBirthday({ name: '  ', month: 6, day: 15 })).toThrow(ValidationError);
    expect(normalizeBirthday({ name: 'あ'.repeat(20), month: 6, day: 15 }).name).toHaveLength(20);
    expect(() => normalizeBirthday({ name: 'あ'.repeat(21), month: 6, day: 15 })).toThrow(ValidationError);
  });

  it('実在しない月日は ValidationError（2/29 は登録できる）', () => {
    expect(normalizeBirthday({ name: 'a', month: 2, day: 29 }).day).toBe(29);
    for (const [month, day] of [[2, 30], [4, 31], [13, 1], [0, 1], [1, 0], [1.5, 1]]) {
      expect(() => normalizeBirthday({ name: 'a', month: month!, day: day! })).toThrow(ValidationError);
    }
  });
});

describe('normalizeBirthdays', () => {
  it('値が無ければ空', () => {
    expect(normalizeBirthdays(undefined)).toEqual([]);
    expect(normalizeBirthdays(null)).toEqual([]);
  });

  it(`${BIRTHDAYS_MAX}人まで`, () => {
    const list = Array.from({ length: BIRTHDAYS_MAX }, (_, i) => ({ name: `子${i}`, month: 1, day: 1 }));
    expect(normalizeBirthdays(list)).toHaveLength(BIRTHDAYS_MAX);
    expect(() => normalizeBirthdays([...list, { name: 'x', month: 1, day: 1 }])).toThrow(ValidationError);
  });
});

describe('birthdaysOn', () => {
  const list = [
    { name: 'さくらちゃん', month: 6, day: 15 },
    { name: 'たろうくん', month: 6, day: 15 },
    { name: 'うるうちゃん', month: 2, day: 29 },
  ];

  it('その日の人を登録の順に返す', () => {
    expect(birthdaysOn(list, LocalDate.of(2027, 6, 15))).toEqual(['さくらちゃん', 'たろうくん']);
    expect(birthdaysOn(list, LocalDate.of(2027, 6, 16))).toEqual([]);
  });

  it('2/29 生まれは、うるう年は 2/29、うるう年でない年は 2/28', () => {
    expect(birthdaysOn(list, LocalDate.of(2028, 2, 29))).toEqual(['うるうちゃん']);
    expect(birthdaysOn(list, LocalDate.of(2028, 2, 28))).toEqual([]);
    expect(birthdaysOn(list, LocalDate.of(2027, 2, 28))).toEqual(['うるうちゃん']);
    expect(birthdaysOn(list, LocalDate.of(2100, 2, 28))).toEqual(['うるうちゃん']);
  });
});

describe('birthdayMessage', () => {
  it('今日・明日・お休み明けで出し分ける', () => {
    expect(birthdayMessage(['さくらちゃん'], 'today')).toBe('さくらちゃん おたんじょうび おめでとう！');
    expect(birthdayMessage(['さくらちゃん'], 'tomorrow')).toBe('あしたは さくらちゃんの おたんじょうび！');
    expect(birthdayMessage(['さくらちゃん'], 'afterDayOff')).toBe('あしたは さくらちゃんの おたんじょうび！');
  });

  it('何人かいれば「と」でつなぐ。いなければ null', () => {
    expect(birthdayMessage(['さくらちゃん', 'たろうくん'], 'today')).toBe('さくらちゃんと たろうくん おたんじょうび おめでとう！');
    expect(birthdayMessage([], 'today')).toBeNull();
  });
});
