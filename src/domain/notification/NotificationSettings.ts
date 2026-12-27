import { ValidationError } from '../checklist/errors';
import type { Weekday } from '../checklist/validation';
import { LocalDate } from '../shared/LocalDate';

/** 通知するリストの上限（アドバイスの設定のリスト ID の一覧と同じ） */
export const NOTIFY_CHECKLIST_IDS_MAX = 50;
/** 「準備がまだ」の既定の時刻（design.md 5.17・Q28） */
export const DEFAULT_NOT_READY_AT = '20:30';

/** 「準備がまだ」の時刻の形（30分刻み。中継サーバーの定期実行が30分ごとのため） */
const NOT_READY_AT = /^([01]\d|2[0-3]):(00|30)$/u;

/** 「準備がまだ」の時刻として使えるか（"20:30" など、30分刻みの "HH:MM"） */
export function isNotReadyTime(value: unknown): value is string {
  return typeof value === 'string' && NOT_READY_AT.test(value);
}

/** 「準備がまだ」を送る日（準備する日の曜日と祝日。design.md 5.17・Q29） */
export interface NotifyDays {
  /** 曜日（0=日〜6=土。昇順・重複なし） */
  readonly weekdays: readonly Weekday[];
  /** 祝日（準備する日が祝日なら、曜日ではなくこれで決める） */
  readonly holidays: boolean;
}

/** 通知する日の既定（すべての曜日と祝日。今までと同じ動き） */
export const ALL_NOTIFY_DAYS: NotifyDays = Object.freeze({
  weekdays: Object.freeze([0, 1, 2, 3, 4, 5, 6] as Weekday[]),
  holidays: true,
});

/** 保存の形の通知する日 */
export interface NotifyDaysSnapshot {
  weekdays: number[];
  holidays: boolean;
}

/** 1つのリストのお休みの期間の上限（design.md 5.17・Q34） */
export const NOTIFY_BREAKS_MAX = 10;
/** お休みの期間1件の長さの上限（両端を含む日数） */
export const NOTIFY_BREAK_DAYS_MAX = 366;

/** お休みの期間（夏休みなど。両端を含む。持って行く日で決める。design.md 5.17・Q34） */
export interface NotifyBreak {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** 保存の形のお休みの期間（"YYYY-MM-DD"） */
export interface NotifyBreakSnapshot {
  from: string;
  to: string;
}

/** 終わった期間か（today より前に終わった） */
export function isBreakOver(b: NotifyBreak, today: LocalDate): boolean {
  return b.to.compareTo(today) < 0;
}

export interface NotificationSettingsSnapshot {
  /** 通知するリスト（既定は空＝どのリストも通知しない） */
  checklistIds: string[];
  /** 準備がまだ（世帯で決めた時刻に、対象日に準備OKでないリストを知らせる） */
  notReady: boolean;
  /** 準備がまだの時刻（"HH:00" か "HH:30"） */
  notReadyAt: string;
  /** 今回だけの持ち物の予告（前の日の12時） */
  upcoming: boolean;
  /** 相手が準備OKにした */
  partnerReady: boolean;
  /** 通知する日（Q29。通知するリストのうち、すべての日でないものだけ。リスト ID → 曜日と祝日） */
  days: Record<string, NotifyDaysSnapshot>;
  /** お休みの期間（Q34・Q35。通知するリストのうち、期間のあるものだけ。リスト ID → 期間） */
  breaks: Record<string, NotifyBreakSnapshot[]>;
}

export type NotificationChanges = Partial<NotificationSettingsSnapshot>;

/**
 * 通知の設定（値オブジェクト。design.md 5.17・Q28）。世帯で共通（AdviceSettings.notification）。
 * 受け取るかは端末ごと（ここには持たない）
 */
export class NotificationSettings {
  private constructor(
    readonly checklistIds: readonly string[],
    readonly notReady: boolean,
    readonly notReadyAt: string,
    readonly upcoming: boolean,
    readonly partnerReady: boolean,
    /** 通知する日（すべての日のリストは持たない） */
    private readonly days: ReadonlyMap<string, NotifyDays>,
    /** お休みの期間（期間の無いリストは持たない。始まりの順） */
    private readonly breaks: ReadonlyMap<string, readonly NotifyBreak[]>,
  ) {
    Object.freeze(this);
  }

  /** 何も保存されていないとき（通知するリストは無し・種類はすべてオン・準備がまだは 20:30） */
  static defaults(): NotificationSettings {
    return new NotificationSettings(Object.freeze([]), true, DEFAULT_NOT_READY_AT, true, true, new Map(), new Map());
  }

  /** 値の無い（足す前の）設定は既定。形の違う値は ValidationError */
  static restore(s: Partial<NotificationSettingsSnapshot> | null | undefined): NotificationSettings {
    if (s === undefined || s === null) return NotificationSettings.defaults();
    if (typeof s !== 'object') throw new ValidationError('通知の設定が不正です', 'notification');
    const list = s.checklistIds ?? [];
    if (!Array.isArray(list)) throw new ValidationError('通知するリストの指定が不正です', 'notification.checklistIds');
    const ids = [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length > 0))];
    if (ids.length > NOTIFY_CHECKLIST_IDS_MAX) throw new ValidationError('リストが多すぎます', 'notification.checklistIds');
    const at = s.notReadyAt ?? DEFAULT_NOT_READY_AT;
    if (!isNotReadyTime(at)) throw new ValidationError('「準備がまだ」の時刻が不正です', 'notification.notReadyAt');
    return new NotificationSettings(
      Object.freeze(ids),
      // 値が無ければ既定（オン）
      s.notReady !== false,
      at,
      s.upcoming !== false,
      s.partnerReady !== false,
      restoreDays(s.days, ids),
      restoreBreaks(s.breaks, ids),
    );
  }

  /** このリストを通知するか（既定は通知しない） */
  notifies(checklistId: string): boolean {
    return this.checklistIds.includes(checklistId);
  }

  /** このリストの通知する日（Q29。既定はすべての曜日と祝日） */
  daysFor(checklistId: string): NotifyDays {
    return this.days.get(checklistId) ?? ALL_NOTIFY_DAYS;
  }

  /**
   * このリストの「準備がまだ」を、準備する日 day に送る日か（Q29）。day が祝日なら「祝日」、祝日でなければその曜日で決める。
   * お休みの日・今回だけの持ち物の扱いは呼ぶ側（scheduledNotices）
   */
  notReadyOn(checklistId: string, day: LocalDate, isHoliday: boolean): boolean {
    const d = this.daysFor(checklistId);
    return isHoliday ? d.holidays : d.weekdays.includes(day.dayOfWeek() as Weekday);
  }

  /**
   * 「準備がまだ」の時刻に届くのが、持って行く日（対象日）の前の日か（Q30）。時刻が対象日の切り替え時刻 switchHour 以降なら
   * 対象日は次の日なので前の日に届く（20:30 なら true）。より前ならその日に届く
   */
  arrivesDayBefore(switchHour: number): boolean {
    return Number(this.notReadyAt.slice(0, 2)) >= switchHour;
  }

  /**
   * このリストの「準備がまだ」が届く曜日（Q30。0=日〜6=土。昇順）。選んだ曜日（持って行く日）から arrivesDayBefore なら前の日にずらす。
   * 祝日の分は曜日が決まらないので含めない
   */
  arrivalWeekdays(checklistId: string, switchHour: number): Weekday[] {
    const shift = this.arrivesDayBefore(switchHour) ? 6 : 0;
    return [...new Set(this.daysFor(checklistId).weekdays.map((w) => ((w + shift) % 7) as Weekday))].sort((a, b) => a - b);
  }

  /** 通知する日を変える（Q29）。通知していないリストは ValidationError。どれも選ばなくてもよい（「準備がまだ」が届かない） */
  withDays(checklistId: string, days: NotifyDays): NotificationSettings {
    if (!this.notifies(checklistId)) throw new ValidationError('通知していないリストです', 'notification.days');
    return this.with({
      days: { ...this.toSnapshot().days, [checklistId]: { weekdays: [...days.weekdays], holidays: days.holidays } },
    });
  }

  /** このリストのお休みの期間（始まりの順。design.md 5.17・Q34） */
  breaksFor(checklistId: string): readonly NotifyBreak[] {
    return this.breaks.get(checklistId) ?? [];
  }

  /** 持って行く日 day が、このリストのお休みの期間の中か（両端を含む）。今回だけの持ち物の扱いは呼ぶ側（scheduledNotices） */
  onBreak(checklistId: string, day: LocalDate): boolean {
    return this.breaksFor(checklistId).some((b) => b.from.compareTo(day) <= 0 && day.compareTo(b.to) <= 0);
  }

  /** お休みの期間を足す（Q34）。today より前に終わった期間はここで消す。通知していないリスト・日付の順が逆・長すぎる・多すぎるなら ValidationError */
  withBreakAdded(checklistId: string, added: NotifyBreak, today: LocalDate): NotificationSettings {
    if (!this.notifies(checklistId)) throw new ValidationError('通知していないリストです', 'notification.breaks');
    if (isBreakOver(added, today)) throw new ValidationError('もう終わった期間です', 'notification.breaks');
    return this.withBreaks(checklistId, [...this.breaksFor(checklistId).filter((b) => !isBreakOver(b, today)), added]);
  }

  /** お休みの期間を消す（無ければそのまま） */
  withBreakRemoved(checklistId: string, removed: NotifyBreak): NotificationSettings {
    return this.withBreaks(
      checklistId,
      this.breaksFor(checklistId).filter((b) => !(b.from.equals(removed.from) && b.to.equals(removed.to))),
    );
  }

  private withBreaks(checklistId: string, list: readonly NotifyBreak[]): NotificationSettings {
    return this.with({ breaks: { ...this.toSnapshot().breaks, [checklistId]: list.map(breakSnapshot) } });
  }

  /** どれかのリストを通知するか */
  get hasLists(): boolean {
    return this.checklistIds.length > 0;
  }

  /** 変えた新しい設定 */
  with(changes: NotificationChanges): NotificationSettings {
    return NotificationSettings.restore({ ...this.toSnapshot(), ...changes });
  }

  /** リストを通知する・しない（通知するリストの末尾に足す）。オフにすると、そのリストの通知する日・お休みの期間も消える */
  withList(checklistId: string, on: boolean): NotificationSettings {
    if (checklistId.length === 0) throw new ValidationError('リストの指定が不正です', 'notification.checklistIds');
    const rest = this.checklistIds.filter((x) => x !== checklistId);
    return this.with({ checklistIds: on ? [...rest, checklistId] : rest });
  }

  toSnapshot(): NotificationSettingsSnapshot {
    return {
      checklistIds: [...this.checklistIds],
      notReady: this.notReady,
      notReadyAt: this.notReadyAt,
      upcoming: this.upcoming,
      partnerReady: this.partnerReady,
      days: Object.fromEntries([...this.days].map(([id, d]) => [id, { weekdays: [...d.weekdays], holidays: d.holidays }])),
      breaks: Object.fromEntries([...this.breaks].map(([id, list]) => [id, list.map(breakSnapshot)])),
    };
  }
}

/**
 * 通知する日を読む（Q29）。値が無ければすべての日。通知するリスト（ids）でないものは捨て、すべての日のものは持たない。
 * 形の違う値は ValidationError
 */
function restoreDays(value: unknown, ids: readonly string[]): ReadonlyMap<string, NotifyDays> {
  const out = new Map<string, NotifyDays>();
  if (value === undefined || value === null) return out;
  if (typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('通知する日の指定が不正です', 'notification.days');
  const raw = value as Record<string, unknown>;
  for (const id of ids) {
    const d = raw[id];
    if (d === undefined) continue;
    const days = notifyDaysOf(d);
    if (days.holidays && days.weekdays.length === 7) continue;
    out.set(id, days);
  }
  return out;
}

function notifyDaysOf(value: unknown): NotifyDays {
  const invalid = () => new ValidationError('通知する日の指定が不正です', 'notification.days');
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid();
  const { weekdays, holidays } = value as { weekdays?: unknown; holidays?: unknown };
  if (!Array.isArray(weekdays) || typeof holidays !== 'boolean') throw invalid();
  const set = new Set<Weekday>();
  for (const w of weekdays as unknown[]) {
    if (typeof w !== 'number' || !Number.isInteger(w) || w < 0 || w > 6) throw invalid();
    set.add(w as Weekday);
  }
  return Object.freeze({ weekdays: Object.freeze([...set].sort((a, b) => a - b)), holidays });
}

function breakSnapshot(b: NotifyBreak): NotifyBreakSnapshot {
  return { from: b.from.toString(), to: b.to.toString() };
}

/**
 * お休みの期間を読む（Q34）。値が無ければ無し。通知するリスト（ids）でないものは捨て、始まりの順・重複なしにそろえる。
 * 形の違う値・上限を超える値は ValidationError
 */
function restoreBreaks(value: unknown, ids: readonly string[]): ReadonlyMap<string, readonly NotifyBreak[]> {
  const out = new Map<string, readonly NotifyBreak[]>();
  if (value === undefined || value === null) return out;
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidBreaks();
  const raw = value as Record<string, unknown>;
  for (const id of ids) {
    const list = raw[id];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw invalidBreaks();
    const unique = new Map(list.map(notifyBreakOf).map((b) => [`${b.from.toString()}/${b.to.toString()}`, b]));
    if (unique.size > NOTIFY_BREAKS_MAX) {
      throw new ValidationError(`お休みの期間は、1つのリストに${NOTIFY_BREAKS_MAX}件までです`, 'notification.breaks');
    }
    if (unique.size === 0) continue;
    out.set(id, Object.freeze([...unique.values()].sort((a, b) => a.from.compareTo(b.from) || a.to.compareTo(b.to))));
  }
  return out;
}

const invalidBreaks = () => new ValidationError('お休みの期間の指定が不正です', 'notification.breaks');

function notifyBreakOf(value: unknown): NotifyBreak {
  if (typeof value !== 'object' || value === null) throw invalidBreaks();
  const { from, to } = value as { from?: unknown; to?: unknown };
  if (typeof from !== 'string' || typeof to !== 'string') throw invalidBreaks();
  const b = { from: parseDay(from), to: parseDay(to) };
  if (b.to.compareTo(b.from) < 0) throw new ValidationError('終わりの日は、始まりの日と同じかそれより後にしてください', 'notification.breaks');
  if (b.to.compareTo(b.from.plusDays(NOTIFY_BREAK_DAYS_MAX - 1)) > 0) {
    throw new ValidationError('お休みの期間は1年までです', 'notification.breaks');
  }
  return Object.freeze(b);
}

function parseDay(text: string): LocalDate {
  try {
    return LocalDate.parse(text);
  } catch {
    throw invalidBreaks();
  }
}
