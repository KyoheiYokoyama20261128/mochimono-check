import type { AdviceSettings } from '../advice/AdviceSettings';
import { isDayOff, type DayLabel } from '../advice/targetDate';
import type { Checklist } from '../checklist/Checklist';
import type { InfoLibrary } from '../info/InfoLibrary';
import { isJapaneseHoliday, type HolidayTable } from '../shared/japaneseHolidays';
import type { LocalDate } from '../shared/LocalDate';

/**
 * 端末に送る通知の中身（design.md 5.17）。中継サーバーが暗号化して送り、Service Worker が出す。
 * 文に入れるのはリスト名・持ち物の名前・表示名だけ（登録情報の中身は入れない）
 */
export interface PushNotice {
  title: string;
  body: string;
  /** 押したときに開く場所（一覧 `/` か、リストのチェック画面 `/lists/<id>`） */
  path: string;
  /** 同じ種類・リストの通知を1つにまとめる印 */
  tag: string;
}

/** 通知の種類（重複を防ぐ印にも使う） */
export type NoticeKind = 'notReady' | 'upcoming' | 'partnerReady';

const listPath = (checklistId: string) => `/lists/${checklistId}`;

/** 相手が準備OKにした（その人のほかのメンバーの端末に送る） */
export function partnerReadyNotice(memberName: string, checklist: Pick<Checklist, 'id' | 'name'>): PushNotice {
  return {
    title: `「${checklist.name}」準備OK`,
    body: `${memberName}が準備OKにしました`,
    path: listPath(checklist.id),
    tag: `partnerReady:${checklist.id}`,
  };
}

/** 設定の［この端末に試しに送る］ */
export function testNotice(): PushNotice {
  return { title: '通知のテスト', body: 'この端末に通知が届きます。', path: '/', tag: 'test' };
}

/** 通知の文に並べる持ち物の数（これより多ければ「ほか2つ」） */
export const NOTICE_ITEM_NAMES_MAX = 3;

/** 通知の対象日の呼び方（cron の時刻の対象日は今日か明日だけ） */
export type NoticeDayLabel = Extract<DayLabel, 'today' | 'tomorrow'>;

const dayWord = (label: NoticeDayLabel) => (label === 'today' ? '今日' : '明日');

/** 名前を NOTICE_ITEM_NAMES_MAX 個まで並べ、残りは「ほか2つ」 */
function joinNames(names: readonly string[], quote: boolean): string {
  const shown = names.slice(0, NOTICE_ITEM_NAMES_MAX);
  const rest = names.length - shown.length;
  const list = quote ? shown.map((n) => `「${n}」`).join('') : shown.join('、');
  if (rest <= 0) return list;
  return quote ? `${list}ほか${rest}つ` : `${list}、ほか${rest}つ`;
}

export interface NotReadyContext {
  /** 対象日（その時刻の。20:30 なら明日） */
  day: LocalDate;
  dayLabel: NoticeDayLabel;
  /** 対象日の区切り（前の日の12時。これより前のチェックは前回の準備。design.md 5.16） */
  roundStart: Date;
}

/**
 * 準備がまだ（design.md 5.17）。対象日に使う持ち物が無い・準備OK（isReadyThisRound）なら null。
 * 準備OKでも前回の準備のままなら、リセットを促す。それ以外は、まだの持ち物を並び順に3つまで
 */
export function notReadyNotice(checklist: Checklist, ctx: NotReadyContext): PushNotice | null {
  if (checklist.neededCount(ctx.day) === 0) return null;
  const base = { path: listPath(checklist.id), tag: `notReady:${checklist.id}` };
  if (checklist.isReady(ctx.day)) {
    if (!checklist.isFromEarlierRound(ctx.roundStart)) return null;
    return { ...base, title: `「${checklist.name}」は前回の準備のままです`, body: `リセットして、${dayWord(ctx.dayLabel)}の準備を始めましょう` };
  }
  const left = checklist.uncheckedItems(ctx.day);
  return {
    ...base,
    title: `「${checklist.name}」の準備がまだです`,
    body: `${dayWord(ctx.dayLabel)}の持ち物 あと${left.length}つ：${joinNames(
      left.map((i) => i.name),
      false,
    )}`,
  };
}

/** 対象日 day の今回だけの持ち物（日付が day。並び順どおり） */
function onlyOnItems(checklist: Checklist, day: LocalDate) {
  return checklist.items.filter((i) => i.onlyOn !== null && i.onlyOn.equals(day));
}

/**
 * 今回だけの持ち物の予告（design.md 5.17）。日付が day の今回だけの持ち物のうち、まだチェック・スキップしていないもの。
 * 無ければ null。お休みの日でも送る
 */
export function upcomingNotice(checklist: Checklist, day: LocalDate, dayLabel: NoticeDayLabel): PushNotice | null {
  const items = onlyOnItems(checklist, day).filter((i) => !checklist.isItemChecked(i.id) && !checklist.isItemSkipped(i.id));
  if (items.length === 0) return null;
  return {
    title: '今回だけの持ち物',
    body: `${dayWord(dayLabel)}の「${checklist.name}」に${joinNames(
      items.map((i) => i.name),
      true,
    )}があります`,
    path: listPath(checklist.id),
    tag: `upcoming:${checklist.id}`,
  };
}

export interface ScheduledNoticesInput extends NotReadyContext {
  /** 定期実行の時刻（日本時間の "HH:MM"。30分ごと） */
  slot: string;
  /** 対象日が切り替わる時刻（時。12。この時刻に予告を送る） */
  switchHour: number;
  settings: AdviceSettings;
  checklists: readonly Checklist[];
  /** 登録情報（お休みの日の判定の、その日の情報の件数に使う） */
  info: InfoLibrary;
  holidays: HolidayTable | null;
}

export interface ScheduledNotice {
  kind: Exclude<NoticeKind, 'partnerReady'>;
  checklistId: string;
  /** 重複を防ぐ印の日（対象日） */
  day: LocalDate;
  notice: PushNotice;
}

const hhmm = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/**
 * その時刻に送る通知（design.md 5.17）。通知するリストだけ。
 * - 予告: 対象日が切り替わる時刻（12:00）に、対象日の今回だけの持ち物（お休みの日でも送る）
 * - 準備がまだ: 世帯で決めた時刻に。対象日がリストの通知する日（Q29）でない・お休みの日（isDayOff。件数はそのリストで
 *   使う語・資料で絞ったその日の情報）なら送らない。ただし、その日の今回だけの持ち物があれば送る
 */
export function scheduledNotices(input: ScheduledNoticesInput): ScheduledNotice[] {
  const n = input.settings.notification;
  const upcomingNow = n.upcoming && input.switchHour < 24 && input.slot === hhmm(input.switchHour);
  const notReadyNow = n.notReady && input.slot === n.notReadyAt;
  if (!upcomingNow && !notReadyNow) return [];
  const out: ScheduledNotice[] = [];
  for (const checklist of input.checklists) {
    if (!n.notifies(checklist.id)) continue;
    if (upcomingNow) {
      const notice = upcomingNotice(checklist, input.day, input.dayLabel);
      if (notice !== null) out.push({ kind: 'upcoming', checklistId: checklist.id, day: input.day, notice });
    }
    if (notReadyNow && sendsNotReady(checklist, input)) {
      const notice = notReadyNotice(checklist, input);
      if (notice !== null) out.push({ kind: 'notReady', checklistId: checklist.id, day: input.day, notice });
    }
  }
  return out;
}

/**
 * 対象日に「準備がまだ」を送るか。今回だけの持ち物がある日は送る。リストのお休みの期間（Q34）・
 * 通知する日（Q29。祝日は「祝日」で決める）でない日・お休みの日は送らない
 */
function sendsNotReady(checklist: Checklist, input: ScheduledNoticesInput): boolean {
  if (onlyOnItems(checklist, input.day).length > 0) return true;
  const { settings, day } = input;
  if (settings.notification.onBreak(checklist.id, day)) return false;
  if (!settings.notification.notReadyOn(checklist.id, day, isJapaneseHoliday(day, input.holidays))) return false;
  const count = input.info.entriesOn(day, settings.audienceFor(checklist.id), (sourceId) => settings.usesSource(sourceId, checklist.id)).length;
  return !isDayOff(day, count, settings.dayOffRuleFor(checklist.id), input.holidays);
}
