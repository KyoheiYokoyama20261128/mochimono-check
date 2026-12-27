import { describe, expect, it } from 'vitest';
import { AdviceSettings } from '../advice/AdviceSettings';
import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { LocalDate } from '../shared/LocalDate';
import { ALL_NOTIFY_DAYS, isBreakOver, isNotReadyTime, NotificationSettings, NOTIFY_CHECKLIST_IDS_MAX } from './NotificationSettings';

const now = new Date('2026-12-12T11:00:00Z');
const actor = 'member-1' as MemberId;

describe('NotificationSettings（design.md 5.17・Q28）', () => {
  it('既定はどのリストも通知しない・種類はすべてオン・準備がまだは 20:30', () => {
    const s = NotificationSettings.defaults();
    expect(s.notifies('a')).toBe(false);
    expect(s.hasLists).toBe(false);
    expect(s.notReady).toBe(true);
    expect(s.notReadyAt).toBe('20:30');
    expect(s.upcoming).toBe(true);
    expect(s.partnerReady).toBe(true);
  });

  it('値が無い（足す前の）設定は既定', () => {
    expect(NotificationSettings.restore(undefined)).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore(null)).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore({})).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore({ notReady: false }).upcoming).toBe(true);
  });

  it('リストを通知する・しないを切り替えられ、新しいリストは通知しない', () => {
    const s = NotificationSettings.defaults().withList('a', true).withList('b', true);
    expect(s.notifies('a')).toBe(true);
    expect(s.notifies('b')).toBe(true);
    expect(s.notifies('c')).toBe(false);
    expect(s.checklistIds).toEqual(['a', 'b']);
    const off = s.withList('a', false);
    expect(off.notifies('a')).toBe(false);
    expect(off.checklistIds).toEqual(['b']);
    // 同じリストを2回オンにしても1つ
    expect(s.withList('b', true).checklistIds).toEqual(['a', 'b']);
    expect(() => s.withList('', true)).toThrow(ValidationError);
  });

  it('重複・空の ID はまとめ、上限を超えれば ValidationError', () => {
    expect(NotificationSettings.restore({ checklistIds: ['a', 'a', '', 'b'] }).checklistIds).toEqual(['a', 'b']);
    const many = Array.from({ length: NOTIFY_CHECKLIST_IDS_MAX + 1 }, (_, i) => `id-${i}`);
    expect(() => NotificationSettings.restore({ checklistIds: many })).toThrow(ValidationError);
    expect(() => NotificationSettings.restore({ checklistIds: 'a' as unknown as string[] })).toThrow(ValidationError);
  });

  it('準備がまだの時刻は30分刻みの "HH:MM" だけ', () => {
    for (const ok of ['00:00', '06:30', '20:30', '23:30']) expect(isNotReadyTime(ok)).toBe(true);
    for (const ng of ['20:15', '24:00', '7:00', '20:30:00', '', 2030, null]) expect(isNotReadyTime(ng)).toBe(false);
    expect(NotificationSettings.defaults().with({ notReadyAt: '21:00' }).notReadyAt).toBe('21:00');
    expect(() => NotificationSettings.defaults().with({ notReadyAt: '21:15' })).toThrow(ValidationError);
  });

  it('種類のスイッチを変えられ、スナップショットで往復できる', () => {
    const s = NotificationSettings.defaults().withList('a', true).with({ notReady: false, upcoming: false, partnerReady: false, notReadyAt: '07:00' });
    expect(s.toSnapshot()).toEqual({ checklistIds: ['a'], notReady: false, notReadyAt: '07:00', upcoming: false, partnerReady: false, days: {}, breaks: {} });
    expect(NotificationSettings.restore(s.toSnapshot())).toEqual(s);
  });
});

describe('NotificationSettings の通知する日（design.md 5.17・Q29）', () => {
  const MON = LocalDate.of(2026, 12, 14);
  const SAT = LocalDate.of(2026, 12, 19);
  const SUN = LocalDate.of(2026, 12, 20);
  const on = NotificationSettings.defaults().withList('a', true).withList('b', true);

  it('既定はすべての曜日と祝日（今までと同じ）', () => {
    expect(on.daysFor('a')).toEqual(ALL_NOTIFY_DAYS);
    for (const day of [MON, SAT, SUN]) {
      expect(on.notReadyOn('a', day, false)).toBe(true);
      expect(on.notReadyOn('a', day, true)).toBe(true);
    }
    expect(on.toSnapshot().days).toEqual({});
  });

  it('選んだ曜日だけ。祝日は曜日にかかわらず「祝日」で決める', () => {
    const s = on.withDays('a', { weekdays: [5, 1, 3, 2, 4, 1], holidays: false }).withDays('b', { weekdays: [6, 0], holidays: true });
    // 曜日は昇順・重複なしにそろえる
    expect(s.daysFor('a')).toEqual({ weekdays: [1, 2, 3, 4, 5], holidays: false });
    expect(s.daysFor('b')).toEqual({ weekdays: [0, 6], holidays: true });
    expect(s.notReadyOn('a', MON, false)).toBe(true);
    expect(s.notReadyOn('a', SAT, false)).toBe(false);
    // 月曜でも祝日なら「祝日」で決まる
    expect(s.notReadyOn('a', MON, true)).toBe(false);
    expect(s.notReadyOn('b', MON, true)).toBe(true);
    expect(s.notReadyOn('b', MON, false)).toBe(false);
    expect(s.notReadyOn('b', SUN, false)).toBe(true);
    // 往復できる
    expect(s.toSnapshot().days).toEqual({ a: { weekdays: [1, 2, 3, 4, 5], holidays: false }, b: { weekdays: [0, 6], holidays: true } });
    expect(NotificationSettings.restore(s.toSnapshot())).toEqual(s);
  });

  it('届く曜日（Q30）: 夜の時刻（12時以降）なら持って行く日の前の日、朝ならその日', () => {
    const s = on.withDays('a', { weekdays: [1, 2, 3, 4, 5], holidays: false }).withDays('b', { weekdays: [1], holidays: true });
    // 20:30（既定）: 月〜金の分は日〜木に届く。月曜の分は日曜に届く
    expect(s.arrivesDayBefore(12)).toBe(true);
    expect(s.arrivalWeekdays('a', 12)).toEqual([0, 1, 2, 3, 4]);
    expect(s.arrivalWeekdays('b', 12)).toEqual([0]);
    // 12:00 ちょうどは次の日の分
    expect(s.with({ notReadyAt: '12:00' }).arrivalWeekdays('b', 12)).toEqual([0]);
    // 朝（11:30・07:00）はその日に届く
    expect(s.with({ notReadyAt: '11:30' }).arrivesDayBefore(12)).toBe(false);
    expect(s.with({ notReadyAt: '07:00' }).arrivalWeekdays('a', 12)).toEqual([1, 2, 3, 4, 5]);
    // 日曜の分は土曜に届く（週をまたぐ）。すべての日・どの日も選ばないとき
    expect(on.withDays('a', { weekdays: [0, 6], holidays: false }).arrivalWeekdays('a', 12)).toEqual([5, 6]);
    expect(on.arrivalWeekdays('a', 12)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(on.withDays('a', { weekdays: [], holidays: true }).arrivalWeekdays('a', 12)).toEqual([]);
  });

  it('どの日も選ばないこともできる（「準備がまだ」が届かない）。すべての日に戻すと持たない', () => {
    const none = on.withDays('a', { weekdays: [], holidays: false });
    expect(none.notReadyOn('a', MON, false)).toBe(false);
    expect(none.notReadyOn('a', MON, true)).toBe(false);
    const all = none.withDays('a', { weekdays: [0, 1, 2, 3, 4, 5, 6], holidays: true });
    expect(all.toSnapshot().days).toEqual({});
    expect(all).toEqual(on);
  });

  it('リストの通知をオフにすると通知する日も消え、もう一度オンにするとすべての日に戻る', () => {
    const s = on.withDays('a', { weekdays: [1], holidays: false });
    const off = s.withList('a', false);
    expect(off.toSnapshot().days).toEqual({});
    expect(off.withList('a', true).daysFor('a')).toEqual(ALL_NOTIFY_DAYS);
    // ほかの設定を変えても残る
    expect(s.with({ notReadyAt: '21:00' }).daysFor('a')).toEqual({ weekdays: [1], holidays: false });
  });

  it('通知していないリストの通知する日は変えられない。保存された値の通知していないリストの分は捨てる', () => {
    expect(() => on.withDays('c', { weekdays: [1], holidays: false })).toThrow(ValidationError);
    const restored = NotificationSettings.restore({ checklistIds: ['a'], days: { a: { weekdays: [1], holidays: false }, z: { weekdays: [2], holidays: true } } });
    expect(restored.toSnapshot().days).toEqual({ a: { weekdays: [1], holidays: false } });
  });

  it('形の違う通知する日は ValidationError', () => {
    for (const days of [
      [],
      'x',
      { a: [1, 2] },
      { a: { weekdays: [7], holidays: true } },
      { a: { weekdays: [-1], holidays: true } },
      { a: { weekdays: [1.5], holidays: true } },
      { a: { weekdays: ['1'], holidays: true } },
      { a: { weekdays: [1] } },
      { a: { weekdays: [1], holidays: 'yes' } },
      { a: { holidays: true } },
    ]) {
      expect(() => NotificationSettings.restore({ checklistIds: ['a'], days } as never)).toThrow(ValidationError);
    }
  });
});

describe('NotificationSettings のお休みの期間（design.md 5.17・Q34・Q35）', () => {
  const d = (m: number, day: number, y = 2027) => LocalDate.of(y, m, day);
  const summer = { from: d(7, 21), to: d(8, 31) };
  const TODAY = d(7, 1);
  const base = NotificationSettings.defaults().withList('school', true).withList('nursery', true);

  it('既定は無し。足すと、そのリストの両端を含む日だけがお休みになる', () => {
    expect(base.breaksFor('school')).toEqual([]);
    expect(base.onBreak('school', d(8, 1))).toBe(false);
    const s = base.withBreakAdded('school', summer, TODAY);
    expect([d(7, 20), d(7, 21), d(8, 31), d(9, 1)].map((x) => s.onBreak('school', x))).toEqual([false, true, true, false]);
    expect(s.onBreak('nursery', d(8, 1))).toBe(false);
    expect(NotificationSettings.restore(s.toSnapshot())).toEqual(s);
  });

  it('始まりの順に並べ、同じ期間は1つにまとめる。消せる', () => {
    const winter = { from: d(12, 25), to: d(1, 7, 2028) };
    const s = base.withBreakAdded('school', winter, TODAY).withBreakAdded('school', summer, TODAY).withBreakAdded('school', summer, TODAY);
    expect(s.breaksFor('school')).toEqual([summer, winter]);
    const rest = s.withBreakRemoved('school', { from: d(7, 21), to: d(8, 31) });
    expect(rest.breaksFor('school')).toEqual([winter]);
    expect(rest.withBreakRemoved('school', winter).toSnapshot().breaks).toEqual({});
  });

  it('足すときに、もう終わった期間を消す（今日までの期間は残す）', () => {
    const s = base.withBreakAdded('school', summer, TODAY);
    const winter = { from: d(12, 25), to: d(12, 31) };
    expect(isBreakOver(summer, d(8, 31))).toBe(false);
    expect(isBreakOver(summer, d(9, 1))).toBe(true);
    expect(s.withBreakAdded('school', winter, d(8, 31)).breaksFor('school')).toEqual([summer, winter]);
    expect(s.withBreakAdded('school', winter, d(9, 1)).breaksFor('school')).toEqual([winter]);
  });

  it('日付の順が逆・1年より長い・もう終わった・10件を超える・通知していないリストは ValidationError', () => {
    const add = (from: LocalDate, to: LocalDate, id = 'school') => () => base.withBreakAdded(id, { from, to }, TODAY);
    expect(add(d(8, 2), d(8, 1))).toThrow('終わりの日は、始まりの日と同じかそれより後にしてください');
    expect(add(d(8, 1), d(8, 1))).not.toThrow();
    expect(add(d(8, 1), d(7, 31, 2028))).not.toThrow(); // うるう年で366日
    expect(add(d(8, 1), d(8, 1, 2028))).toThrow('お休みの期間は1年までです');
    expect(add(d(6, 1), d(6, 30))).toThrow('もう終わった期間です');
    expect(add(d(8, 1), d(8, 2), 'other')).toThrow(ValidationError);
    const ten = Array.from({ length: 10 }, (_, i) => i + 1).reduce((s, n) => s.withBreakAdded('school', { from: d(8, n), to: d(8, n) }, TODAY), base);
    expect(() => ten.withBreakAdded('school', { from: d(9, 1), to: d(9, 1) }, TODAY)).toThrow('お休みの期間は、1つのリストに10件までです');
  });

  it('リストの通知をオフにすると期間も消える。形の違う値は ValidationError', () => {
    const s = base.withBreakAdded('school', summer, TODAY);
    expect(s.withList('school', false).withList('school', true).breaksFor('school')).toEqual([]);
    for (const breaks of [[], 'x', { school: {} }, { school: [null] }, { school: [{ from: '2027-07-21' }] }, { school: [{ from: '7/21', to: '8/31' }] }]) {
      expect(() => NotificationSettings.restore({ checklistIds: ['school'], breaks: breaks as never })).toThrow(ValidationError);
    }
  });
});

describe('AdviceSettings.notification', () => {
  it('既定は通知しない。値の無い古いスナップショットも既定', () => {
    expect(AdviceSettings.defaults().notification).toEqual(NotificationSettings.defaults());
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = AdviceSettings.defaults().toSnapshot();
    delete old.notification;
    expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).notification).toEqual(NotificationSettings.defaults());
  });

  it('リスト・種類を変えると、ほかの設定はそのままで操作者と日時を記録する', () => {
    const base = AdviceSettings.defaults().update({ kidsMode: true }, null, now);
    const s = base.withNotificationList('a', true, actor, now).withNotification({ notReadyAt: '21:30' }, actor, now);
    expect(s.notification.notifies('a')).toBe(true);
    expect(s.notification.notReadyAt).toBe('21:30');
    expect(s.kidsMode).toBe(true);
    expect(s.updatedBy).toBe(actor);
    expect(s.updatedAt).toEqual(now);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
  });

  it('通知する日を変えると、操作者と日時を記録する（Q29）', () => {
    const s = AdviceSettings.defaults()
      .withNotificationList('a', true, null, now)
      .withNotificationDays('a', { weekdays: [0, 6], holidays: true }, actor, now);
    expect(s.notification.daysFor('a')).toEqual({ weekdays: [0, 6], holidays: true });
    expect(s.updatedBy).toBe(actor);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
  });
});
