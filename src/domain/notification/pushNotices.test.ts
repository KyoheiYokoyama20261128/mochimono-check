import { describe, expect, it } from 'vitest';
import { isPushMessage } from '../../../contract/push';
import { AdviceSettings } from '../advice/AdviceSettings';
import { Checklist } from '../checklist/Checklist';
import { InfoLibrary } from '../info/InfoLibrary';
import { sourceEntry } from '../info/infoTestHelpers';
import { HolidayTable } from '../shared/japaneseHolidays';
import { LocalDate } from '../shared/LocalDate';
import {
  notReadyNotice,
  partnerReadyNotice,
  scheduledNotices,
  testNotice,
  upcomingNotice,
  type ScheduledNoticesInput,
} from './pushNotices';

const list = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: '保育園' };

describe('partnerReadyNotice', () => {
  it('リスト名と準備OKにした人の表示名を入れ、そのリストのチェック画面を開く', () => {
    const n = partnerReadyNotice('パパ', list);
    expect(n).toEqual({
      title: '「保育園」準備OK',
      body: 'パパが準備OKにしました',
      path: `/lists/${list.id}`,
      tag: `partnerReady:${list.id}`,
    });
    // Service Worker が受け付ける形
    expect(isPushMessage(n)).toBe(true);
  });
});

describe('testNotice', () => {
  it('一覧を開く「通知のテスト」', () => {
    const n = testNotice();
    expect(n.title).toBe('通知のテスト');
    expect(n.path).toBe('/');
    expect(isPushMessage(n)).toBe(true);
  });
});

/** 2026-12-14(月) が対象日。区切りは 12/13 12:00（日本時間） */
const MON = LocalDate.of(2026, 12, 14);
const SUN = LocalDate.of(2026, 12, 13);
const roundStartOf = (day: LocalDate) => new Date(Date.UTC(day.year, day.month - 1, day.day - 1, 3));
const BEFORE_ROUND = new Date('2026-12-12T11:00:00Z'); // 12/12 20:00（前回）
const IN_ROUND = new Date('2026-12-13T11:00:00Z'); // 12/13 20:00（今回）

/** 持ち物 着替え・連絡帳・水筒・帽子（毎日） */
function nursery(id = list.id, name = '保育園'): Checklist {
  return Checklist.create({ id, name, now: BEFORE_ROUND })
    .addItem({ id: 'a', name: '着替え', quantity: 3 }, BEFORE_ROUND)
    .addItem({ id: 'b', name: '連絡帳' }, BEFORE_ROUND)
    .addItem({ id: 'c', name: '水筒' }, BEFORE_ROUND)
    .addItem({ id: 'd', name: '帽子' }, BEFORE_ROUND);
}

const checkAll = (c: Checklist, at: Date) => c.items.reduce((x, i) => x.toggleItem(i.id, at), c);

describe('notReadyNotice（準備がまだ）', () => {
  const ctx = { day: MON, dayLabel: 'tomorrow' as const, roundStart: roundStartOf(MON) };

  it('まだの持ち物を並び順に3つまで、残りは「ほか」', () => {
    const n = notReadyNotice(nursery(), ctx);
    expect(n).toEqual({
      title: '「保育園」の準備がまだです',
      body: '明日の持ち物 あと4つ：着替え、連絡帳、水筒、ほか1つ',
      path: `/lists/${list.id}`,
      tag: `notReady:${list.id}`,
    });
    expect(isPushMessage(n)).toBe(true);
    const two = nursery().toggleItem('a', IN_ROUND).toggleItem('c', IN_ROUND);
    expect(notReadyNotice(two, { ...ctx, dayLabel: 'today' })?.body).toBe('今日の持ち物 あと2つ：連絡帳、帽子');
  });

  it('スキップした持ち物・その日に使わない曜日の持ち物は数えない', () => {
    const c = nursery()
      .addItem({ id: 'e', name: 'プール袋', weekdays: [3] }, BEFORE_ROUND)
      .toggleItem('a', IN_ROUND)
      .toggleItem('b', IN_ROUND)
      .skipItem('d', IN_ROUND);
    expect(notReadyNotice(c, ctx)?.body).toBe('明日の持ち物 あと1つ：水筒');
  });

  it('今回の準備で準備OKなら送らない。前回の準備のままなら、リセットを促す', () => {
    expect(notReadyNotice(checkAll(nursery(), IN_ROUND), ctx)).toBeNull();
    expect(notReadyNotice(checkAll(nursery(), BEFORE_ROUND), ctx)).toEqual({
      title: '「保育園」は前回の準備のままです',
      body: 'リセットして、明日の準備を始めましょう',
      path: `/lists/${list.id}`,
      tag: `notReady:${list.id}`,
    });
  });

  it('対象日に使う持ち物が無いリストには送らない', () => {
    expect(notReadyNotice(Checklist.create({ id: 'x', name: '空', now: BEFORE_ROUND }), ctx)).toBeNull();
    const weekly = Checklist.create({ id: 'x', name: 'プール', now: BEFORE_ROUND }).addItem({ id: 'p', name: '水着', weekdays: [3] }, BEFORE_ROUND);
    expect(notReadyNotice(weekly, ctx)).toBeNull();
  });
});

describe('upcomingNotice（今回だけの持ち物の予告）', () => {
  it('日付がその日の今回だけの持ち物の名前を「」で並べる。ほかの日・チェック済み・スキップは除く', () => {
    const c = nursery()
      .addItem({ id: 'o1', name: 'お弁当', onlyOn: MON }, BEFORE_ROUND)
      .addItem({ id: 'o2', name: '絵の具', onlyOn: MON }, BEFORE_ROUND)
      .addItem({ id: 'o3', name: '体操服', onlyOn: LocalDate.of(2026, 12, 15) }, BEFORE_ROUND)
      .addItem({ id: 'o4', name: 'スモック', onlyOn: MON }, BEFORE_ROUND)
      .toggleItem('o4', IN_ROUND);
    expect(upcomingNotice(c, MON, 'tomorrow')).toEqual({
      title: '今回だけの持ち物',
      body: '明日の「保育園」に「お弁当」「絵の具」があります',
      path: `/lists/${list.id}`,
      tag: `upcoming:${list.id}`,
    });
    expect(upcomingNotice(c.skipItem('o1', IN_ROUND).skipItem('o2', IN_ROUND), MON, 'tomorrow')).toBeNull();
  });

  it('4つ以上は3つまでと「ほか」。今回だけの持ち物が無ければ null', () => {
    const names = ['お弁当', '絵の具', '体操服', 'スモック', '上履き'];
    const c = names.reduce((x, name, i) => x.addItem({ id: `o${i}`, name, onlyOn: MON }, BEFORE_ROUND), nursery());
    expect(upcomingNotice(c, MON, 'tomorrow')?.body).toBe('明日の「保育園」に「お弁当」「絵の具」「体操服」ほか2つがあります');
    expect(upcomingNotice(nursery(), MON, 'tomorrow')).toBeNull();
  });
});

describe('scheduledNotices', () => {
  const settings = (changes: Parameters<AdviceSettings['withNotification']>[0] = {}, ids: string[] = [list.id]) =>
    ids.reduce((s, id) => s.withNotificationList(id, true, null, BEFORE_ROUND), AdviceSettings.defaults()).withNotification(changes, null, BEFORE_ROUND);

  function input(overrides: Partial<ScheduledNoticesInput> = {}): ScheduledNoticesInput {
    const day = overrides.day ?? MON;
    return {
      slot: '20:30',
      day,
      dayLabel: 'tomorrow',
      roundStart: roundStartOf(day),
      switchHour: 12,
      settings: settings(),
      checklists: [nursery()],
      info: InfoLibrary.empty(),
      holidays: null,
      ...overrides,
    };
  }

  const kinds = (i: ScheduledNoticesInput) => scheduledNotices(i).map((n) => `${n.kind}:${n.checklistId}:${n.day.toString()}`);

  it('「準備がまだ」は世帯で決めた時刻だけ（既定 20:30）。種類がオフなら送らない', () => {
    expect(kinds(input())).toEqual([`notReady:${list.id}:2026-12-14`]);
    expect(kinds(input({ slot: '21:00' }))).toEqual([]);
    expect(kinds(input({ slot: '21:00', settings: settings({ notReadyAt: '21:00' }) }))).toEqual([`notReady:${list.id}:2026-12-14`]);
    expect(kinds(input({ settings: settings({ notReady: false }) }))).toEqual([]);
  });

  it('通知するリストに選んだリストだけ（既定はどのリストも通知しない）', () => {
    const other = nursery('other-list', '習い事');
    expect(kinds(input({ checklists: [nursery(), other] }))).toEqual([`notReady:${list.id}:2026-12-14`]);
    expect(kinds(input({ settings: AdviceSettings.defaults() }))).toEqual([]);
  });

  it('対象日がお休みの日（土日・祝日で情報が無い）なら「準備がまだ」を送らない', () => {
    // 日曜が対象日（土曜の夜）
    expect(kinds(input({ day: SUN }))).toEqual([]);
    // 祝日（2027-01-11 成人の日。holidays が無ければ計算で判定）
    expect(kinds(input({ day: LocalDate.of(2027, 1, 11) }))).toEqual([]);
    // リストの「土日祝日はお休み」がオフなら送る
    const s = settings().withWeekendDayOff(list.id, false, null, BEFORE_ROUND);
    expect(kinds(input({ day: SUN, settings: s }))).toEqual([`notReady:${list.id}:2026-12-13`]);
  });

  it('お休みの日でも、その日の情報（そのリストで使う語・資料で絞る）があれば送る', () => {
    const info = InfoLibrary.of([sourceEntry('s1', [{ date: SUN, content: '発表会' }])]);
    expect(kinds(input({ day: SUN, info }))).toEqual([`notReady:${list.id}:2026-12-13`]);
    // 資料をそのリストで使わないなら、情報が無いのと同じ
    const s = settings().withSourceUsed('s1', list.id, false, null, BEFORE_ROUND);
    expect(kinds(input({ day: SUN, info, settings: s }))).toEqual([]);
  });

  it('お休みの日でも、その日の今回だけの持ち物があれば「準備がまだ」を送る', () => {
    const c = nursery().addItem({ id: 'o1', name: 'お弁当', onlyOn: SUN }, BEFORE_ROUND);
    expect(kinds(input({ day: SUN, checklists: [c] }))).toEqual([`notReady:${list.id}:2026-12-13`]);
  });

  it('リストの通知する日（Q29）の日だけ送る。祝日は曜日にかかわらず「祝日」で決める', () => {
    const weekend = nursery('weekend-list', '週末');
    const s = settings({}, [list.id, weekend.id])
      .withWeekendDayOff(weekend.id, false, null, BEFORE_ROUND)
      .withNotificationDays(list.id, { weekdays: [1, 2, 3, 4, 5], holidays: false }, null, BEFORE_ROUND)
      .withNotificationDays(weekend.id, { weekdays: [0, 6], holidays: true }, null, BEFORE_ROUND);
    const both = { settings: s, checklists: [nursery(), weekend] };
    // 月曜の分（日曜の夜）: 平日用だけ
    expect(kinds(input({ ...both, day: MON }))).toEqual([`notReady:${list.id}:2026-12-14`]);
    // 日曜の分（土曜の夜）: 週末用だけ（平日用はお休みの日でもあり、曜日も選んでいない）
    expect(kinds(input({ ...both, day: SUN }))).toEqual(['notReady:weekend-list:2026-12-13']);
    // 月曜の祝日（2027-01-11 成人の日）: 週末用だけ（月曜は選んでいないが「祝日」で決まる）
    expect(kinds(input({ ...both, day: LocalDate.of(2027, 1, 11) }))).toEqual(['notReady:weekend-list:2027-01-11']);
  });

  it('祝日の一覧（holidays-jp）があれば、それで祝日かを決める', () => {
    const s = settings().withWeekendDayOff(list.id, false, null, BEFORE_ROUND).withNotificationDays(
      list.id,
      { weekdays: [1, 2, 3, 4, 5], holidays: false },
      null,
      BEFORE_ROUND,
    );
    // 一覧で 2026-12-14(月) を祝日とすると送らない。一覧に無い年は計算（普通の月曜）で送る
    const table = HolidayTable.of([LocalDate.of(2026, 12, 14)]);
    expect(kinds(input({ settings: s, holidays: table }))).toEqual([]);
    expect(kinds(input({ settings: s, holidays: null }))).toEqual([`notReady:${list.id}:2026-12-14`]);
  });

  it('選んでいない日でも、その日の今回だけの持ち物があれば送る。どの日も選ばなければ送らない', () => {
    const s = settings().withNotificationDays(list.id, { weekdays: [], holidays: false }, null, BEFORE_ROUND);
    expect(kinds(input({ settings: s }))).toEqual([]);
    const c = nursery().addItem({ id: 'o1', name: 'お弁当', onlyOn: MON }, BEFORE_ROUND);
    expect(kinds(input({ settings: s, checklists: [c] }))).toEqual([`notReady:${list.id}:2026-12-14`]);
    // 予告は通知する日に関係なく送る
    expect(kinds(input({ slot: '12:00', settings: s, checklists: [c] }))).toEqual([`upcoming:${list.id}:2026-12-14`]);
  });

  it('選んだ日でも、お休みの日なら送らない（お休みの日の扱いも一緒に使う）', () => {
    const s = settings().withNotificationDays(list.id, { weekdays: [0, 6], holidays: true }, null, BEFORE_ROUND);
    expect(kinds(input({ day: SUN, settings: s }))).toEqual([]);
  });

  it('対象日がリストのお休みの期間（Q34）なら「準備がまだ」を送らない。休み明けの前の晩からは送る', () => {
    const other = nursery('other-list', '習い事');
    const FRI = LocalDate.of(2026, 12, 11);
    const s = settings({}, [list.id, other.id]).withNotificationBreakAdded(list.id, { from: LocalDate.of(2026, 12, 9), to: FRI }, null, new Date('2026-12-01T03:00:00Z'));
    const both = { settings: s, checklists: [nursery(), other] };
    // 期間の最後の日の分（木曜の夜）はほかのリストだけ。月曜の分は両方
    expect(kinds(input({ ...both, day: FRI }))).toEqual(['notReady:other-list:2026-12-11']);
    expect(kinds(input({ ...both, day: MON }))).toEqual([`notReady:${list.id}:2026-12-14`, 'notReady:other-list:2026-12-14']);
    // 期間の中でも、今回だけの持ち物があれば送る（予告も）
    const c = nursery().addItem({ id: 'o1', name: '水着', onlyOn: FRI }, BEFORE_ROUND);
    expect(kinds(input({ settings: s, checklists: [c], day: FRI }))).toEqual([`notReady:${list.id}:2026-12-11`]);
    expect(kinds(input({ slot: '12:00', settings: s, checklists: [c], day: FRI }))).toEqual([`upcoming:${list.id}:2026-12-11`]);
    // 登録した情報があるだけでは送らない（お休みの期間は利用者が決めた日なので）
    const info = InfoLibrary.of([sourceEntry('s1', [{ date: FRI, content: 'プール開放' }])]);
    expect(kinds(input({ settings: s, info, day: FRI }))).toEqual([]);
  });

  it('予告は対象日が切り替わる12:00に、お休みの日でも送る。予告がオフなら送らない', () => {
    const c = nursery().addItem({ id: 'o1', name: 'お弁当', onlyOn: SUN }, BEFORE_ROUND);
    expect(kinds(input({ slot: '12:00', day: SUN, checklists: [c] }))).toEqual([`upcoming:${list.id}:2026-12-13`]);
    expect(kinds(input({ slot: '12:30', day: SUN, checklists: [c] }))).toEqual([]);
    expect(kinds(input({ slot: '12:00', day: SUN, checklists: [c], settings: settings({ upcoming: false }) }))).toEqual([]);
  });

  it('「準備がまだ」の時刻が12:00なら、予告と両方を送る', () => {
    const c = nursery().addItem({ id: 'o1', name: 'お弁当', onlyOn: MON }, BEFORE_ROUND);
    expect(kinds(input({ slot: '12:00', checklists: [c], settings: settings({ notReadyAt: '12:00' }) }))).toEqual([
      `upcoming:${list.id}:2026-12-14`,
      `notReady:${list.id}:2026-12-14`,
    ]);
  });
});
