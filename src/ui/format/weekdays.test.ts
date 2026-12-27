import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { Item } from '../../domain/checklist/Item';
import {
  weekdayRunsText,
  addedOnlyOnNotice,
  checklistRoundStart,
  checklistTargetDay,
  earlierRoundText,
  isShownLater,
  noItemsOnDayText,
  notNeededText,
  onlyOnHint,
  quotedNames,
  scheduleMark,
  shownFromText,
  unusedItemsText,
  WEEKDAY_CHOICES,
  weekdaysMark,
  weekendMark,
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

  it('D2 の日付の説明（前の日の12時から出る。Q21）', () => {
    expect(onlyOnHint(LocalDate.of(2026, 12, 10))).toBe(
      '12/10(木) に使う持ち物です。前の日の12時からチェック画面に出て、過ぎたら次のリセットで消えます',
    );
  });
});

describe('shownFromText / isShownLater / addedOnlyOnNotice（design.md 5.10・Q21）', () => {
  // TZ=Asia/Tokyo 固定。12/6(日) 6:50（チェック画面の対象日は 12/6）
  const sundayMorning = new Date('2026-12-06T06:50:00+09:00');
  const fridayNight = new Date('2026-12-04T20:00:00+09:00');

  it('出はじめる時刻: 前の日が今日・明日なら「今日」「明日」、それ以外は日付', () => {
    expect(shownFromText(LocalDate.of(2026, 12, 7), sundayMorning)).toBe('今日 12時');
    expect(shownFromText(LocalDate.of(2026, 12, 8), sundayMorning)).toBe('明日 12時');
    expect(shownFromText(LocalDate.of(2026, 12, 15), sundayMorning)).toBe('12/14(月) 12時');
    expect(shownFromText(LocalDate.of(2026, 12, 7), fridayNight)).toBe('12/6(日) 12時');
  });

  it('まだ出ていないのは日付が対象日より後のときだけ', () => {
    expect(isShownLater(LocalDate.of(2026, 12, 6), sundayMorning)).toBe(false);
    expect(isShownLater(LocalDate.of(2026, 12, 7), sundayMorning)).toBe(true);
    // 12時を過ぎると対象日は明日（12/7）なので出ている
    expect(isShownLater(LocalDate.of(2026, 12, 7), new Date('2026-12-06T12:00:00+09:00'))).toBe(false);
  });

  it('チェック画面の知らせ（まだ出ないときだけ「いつから」を付ける）', () => {
    const date = LocalDate.of(2026, 12, 7);
    expect(addedOnlyOnNotice({ names: ['お弁当'], date }, sundayMorning)).toBe(
      '「お弁当」を 12/7(月) の持ち物に追加しました。今日 12時からこの画面に出ます',
    );
    expect(addedOnlyOnNotice({ names: ['お弁当'], date }, new Date('2026-12-06T20:00:00+09:00'))).toBe(
      '「お弁当」を 12/7(月) の持ち物に追加しました',
    );
  });

  it('資料の中身の知らせ（リスト名と「チェック画面に出ます」）', () => {
    expect(
      addedOnlyOnNotice({ names: ['お弁当'], date: LocalDate.of(2026, 12, 15), listName: '保育園' }, sundayMorning),
    ).toBe('「お弁当」を「保育園」の 12/15(火) の持ち物に追加しました。12/14(月) 12時からチェック画面に出ます');
    expect(
      addedOnlyOnNotice({ names: ['上履き'], date: LocalDate.of(2026, 12, 6), listName: '保育園' }, sundayMorning),
    ).toBe('「上履き」を「保育園」の 12/6(日) の持ち物に追加しました');
  });

  it('まとめて足したときは名前を並べる。4件以上は3件と「ほか n件」（design-advice.md Q-A43）', () => {
    const date = LocalDate.of(2026, 12, 7);
    expect(addedOnlyOnNotice({ names: ['お弁当', '水筒'], date }, sundayMorning)).toBe(
      '「お弁当」「水筒」を 12/7(月) の持ち物に追加しました。今日 12時からこの画面に出ます',
    );
    expect(quotedNames(['お弁当', '水筒', '帽子'])).toBe('「お弁当」「水筒」「帽子」');
    expect(quotedNames(['お弁当', '水筒', '帽子', '着替え', 'タオル'])).toBe('「お弁当」「水筒」「帽子」ほか2件');
  });
});

describe('前回の準備のまま（design.md 5.16）', () => {
  // TZ=Asia/Tokyo 固定
  const jst = (t: string) => new Date(`${t}+09:00`);

  it('区切りは対象日の前の日の12時', () => {
    expect(checklistRoundStart(LocalDate.parse('2026-12-12'))).toEqual(jst('2026-12-11T12:00:00'));
  });

  it('説明はいちばん新しい操作の時刻の対象日（12時前は今日、12時以降は明日の分）', () => {
    expect(earlierRoundText(jst('2026-12-10T20:00:00'))).toBe('12/11(金) の分のチェックが残っています');
    expect(earlierRoundText(jst('2026-12-11T07:30:00'))).toBe('12/11(金) の分のチェックが残っています');
  });
});

describe('weekdayRunsText（通知が届く日。design.md 5.17・Q30）', () => {
  it('続く曜日は「〜」でつなぎ、2つまでは「・」で並べる', () => {
    expect(weekdayRunsText([0, 1, 2, 3, 4])).toBe('日〜木');
    expect(weekdayRunsText([1, 2, 3, 4, 5])).toBe('月〜金');
    expect(weekdayRunsText([0])).toBe('日');
    expect(weekdayRunsText([5, 6])).toBe('金・土');
    expect(weekdayRunsText([1, 3, 5])).toBe('月・水・金');
  });

  it('週をまたいで続く曜日もつなぎ、並びは月曜始まりで、つながりの最初の曜日の順', () => {
    expect(weekdayRunsText([6, 0])).toBe('土・日');
    expect(weekdayRunsText([6, 0, 1])).toBe('土〜月');
    expect(weekdayRunsText([0, 2, 3, 4])).toBe('火〜木・日');
    expect(weekdayRunsText([5, 6, 0, 2])).toBe('火・金〜日');
  });

  it('7曜日すべては「毎日」、空なら空文字', () => {
    expect(weekdayRunsText([0, 1, 2, 3, 4, 5, 6])).toBe('毎日');
    expect(weekdayRunsText([])).toBe('');
  });
});

describe('時間割と、使わない持ち物をたたむ（design.md 5.18）', () => {
  it('表に無い土日の印は月曜始まりの順', () => {
    expect(weekendMark([6])).toBe('土');
    expect(weekendMark([0, 6])).toBe('土日');
  });

  it('たたんだ持ち物の見出し', () => {
    expect(unusedItemsText('today', 1)).toBe('今日使わない持ち物 1件');
    expect(unusedItemsText('tomorrow', 6)).toBe('明日使わない持ち物 6件');
  });
});
