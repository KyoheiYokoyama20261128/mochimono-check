import { describe, expect, it } from 'vitest';
import { LocalDate } from '../shared/LocalDate';
import { Checklist } from './Checklist';
import { ValidationError } from './errors';
import {
  isEmptyWeekdayTableDraft,
  mergeWorkweek,
  newWeekdayTableRow,
  toggleWeekdayTableDay,
  weekdayTableDraft,
  weekdayTableRows,
} from './weekdayTable';

const t0 = new Date('2026-12-01T10:00:00Z');
const t1 = new Date('2026-12-01T11:00:00Z');
/** 火曜日 */
const TUESDAY = LocalDate.of(2026, 12, 8);

/** 連絡帳（毎日）・国語（月火）・体操服×2（火・土）・習字（水）・遠足の弁当（12/8 だけ） */
function school(): Checklist {
  return Checklist.create({ id: 'c', name: '小学校', now: t0 })
    .addItem({ id: 'book', name: '連絡帳' }, t0)
    .addItem({ id: 'ja', name: '国語', icon: 'japanese', weekdays: [1, 2] }, t0)
    .addItem({ id: 'gym', name: '体操服', quantity: 2, weekdays: [2, 6] }, t0)
    .addItem({ id: 'brush', name: '習字', weekdays: [3] }, t0)
    .addItem({ id: 'lunch', name: '弁当', onlyOn: TUESDAY }, t0);
}

describe('mergeWorkweek', () => {
  it('土日を残して月〜金を置き換える', () => {
    expect(mergeWorkweek([0, 2, 6], [1, 5])).toEqual([0, 1, 5, 6]);
    expect(mergeWorkweek([2, 6], [])).toEqual([6]);
    expect(mergeWorkweek([1, 2], [])).toEqual([]);
    expect(mergeWorkweek(null, [4, 1])).toEqual([1, 4]);
  });
});

describe('表の行', () => {
  it('曜日付きの持ち物だけを、リストの順に出す。土日は分けて持つ', () => {
    expect(weekdayTableRows(school().items)).toEqual([
      { itemId: 'ja', name: '国語', icon: 'japanese', weekend: [], before: [1, 2], days: [1, 2] },
      { itemId: 'gym', name: '体操服 ×2', icon: null, weekend: [6], before: [2], days: [2] },
      { itemId: 'brush', name: '習字', icon: null, weekend: [], before: [3], days: [3] },
    ]);
  });

  it('変えていなければ・元に戻せば、保存する変更は無い', () => {
    const [ja] = weekdayTableRows(school().items);
    expect(isEmptyWeekdayTableDraft(weekdayTableDraft([ja!]))).toBe(true);
    const back = toggleWeekdayTableDay(toggleWeekdayTableDay(ja!, 1), 1);
    expect(back.days).toEqual([1, 2]);
    expect(isEmptyWeekdayTableDraft(weekdayTableDraft([back]))).toBe(true);
  });

  it('変えた行は更新、曜日の無くなった持ち物は削除、足した行は追加。足したばかりで曜日の無い行は追加しない', () => {
    const [ja, gym, brush] = weekdayTableRows(school().items);
    const draft = weekdayTableDraft([
      toggleWeekdayTableDay(ja!, 5),
      // 土曜が残るので削除ではなく更新
      toggleWeekdayTableDay(gym!, 2),
      toggleWeekdayTableDay(brush!, 3),
      toggleWeekdayTableDay(newWeekdayTableRow('算数', 'arithmetic'), 4),
      newWeekdayTableRow('音楽', 'music'),
    ]);
    expect(draft).toEqual({
      updates: [
        { itemId: 'ja', workweek: [1, 2, 5] },
        { itemId: 'gym', workweek: [] },
      ],
      additions: [{ name: '算数', icon: 'arithmetic', weekdays: [4] }],
      removals: ['brush'],
    });
    expect(isEmptyWeekdayTableDraft(draft)).toBe(false);
  });
});

describe('Checklist.applyWeekdayTable', () => {
  it('更新・追加・削除をまとめて反映する。土日・数量・チェックは残り、足した持ち物は末尾', () => {
    const before = school().toggleItem('gym', t0);
    const after = before.applyWeekdayTable(
      {
        updates: [{ itemId: 'gym', workweek: [1, 4] }],
        additions: [{ id: 'math', name: '算数', icon: 'arithmetic', weekdays: [1, 2] }],
        removals: ['brush'],
      },
      t1,
    );
    expect(after.items.map((i) => i.id)).toEqual(['book', 'ja', 'gym', 'lunch', 'math']);
    expect(after.getItem('gym').weekdays).toEqual([1, 4, 6]);
    expect(after.getItem('gym').quantity).toBe(2);
    expect(after.isItemChecked('gym')).toBe(true);
    const math = after.getItem('math');
    expect([math.name, math.quantity, math.icon, math.weekdays]).toEqual(['算数', 1, 'arithmetic', [1, 2]]);
  });

  it('表を開いているあいだに消された持ち物の更新・削除は無視し、変わらなければ自身を返す', () => {
    const c = school();
    expect(c.applyWeekdayTable({ updates: [{ itemId: 'gone', workweek: [1] }], additions: [], removals: ['gone2'] }, t1)).toBe(c);
    expect(c.applyWeekdayTable({ updates: [{ itemId: 'ja', workweek: [1, 2] }], additions: [], removals: [] }, t1)).toBe(c);
  });

  it('使う曜日が無くなる更新・追加は ValidationError（曜日なし＝毎日になるのを防ぐ）', () => {
    const c = school();
    const none = { updates: [], additions: [], removals: [] };
    expect(() => c.applyWeekdayTable({ ...none, updates: [{ itemId: 'ja', workweek: [] }] }, t1)).toThrow(ValidationError);
    expect(() => c.applyWeekdayTable({ ...none, additions: [{ id: 'x', name: '算数', icon: null, weekdays: [] }] }, t1)).toThrow(
      ValidationError,
    );
    // 土曜が残るなら、月〜金を全部外せる
    expect(c.applyWeekdayTable({ ...none, updates: [{ itemId: 'gym', workweek: [] }] }, t1).getItem('gym').weekdays).toEqual([6]);
  });

  it('土日もある持ち物の月〜金を全部選ぶと、毎日になる', () => {
    const c = school().updateItem('gym', { weekdays: [0, 2, 6] }, t0);
    const after = c.applyWeekdayTable({ updates: [{ itemId: 'gym', workweek: [1, 2, 3, 4, 5] }], additions: [], removals: [] }, t1);
    expect(after.getItem('gym').weekdays).toBeNull();
  });
});

describe('対象日に使う持ち物・使わない持ち物に分ける', () => {
  it('曜日だけで分け、並び順は変えない。チェックしても移らない。ほかの日の今回だけの持ち物はどちらにも入らない', () => {
    const c = school().toggleItem('brush', t0);
    const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);
    expect(ids(c.itemsNeededOn(TUESDAY))).toEqual(['book', 'ja', 'gym', 'lunch']);
    expect(ids(c.itemsNotNeededOn(TUESDAY))).toEqual(['brush']);
    const wednesday = TUESDAY.plusDays(1);
    expect(ids(c.itemsNeededOn(wednesday))).toEqual(['book', 'brush']);
    expect(ids(c.itemsNotNeededOn(wednesday))).toEqual(['ja', 'gym']);
  });

  it('今回だけスキップした持ち物は、使う持ち物の方に残る（一覧から消えない）', () => {
    const c = school().skipItem('ja', t1);
    expect(c.itemsNeededOn(TUESDAY).map((i) => i.id)).toContain('ja');
  });
});
