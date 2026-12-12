import { ValidationError } from '../checklist/errors';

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
  ) {
    Object.freeze(this);
  }

  /** 何も保存されていないとき（通知するリストは無し・種類はすべてオン・準備がまだは 20:30） */
  static defaults(): NotificationSettings {
    return new NotificationSettings(Object.freeze([]), true, DEFAULT_NOT_READY_AT, true, true);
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
    );
  }

  /** このリストを通知するか（既定は通知しない） */
  notifies(checklistId: string): boolean {
    return this.checklistIds.includes(checklistId);
  }

  /** どれかのリストを通知するか */
  get hasLists(): boolean {
    return this.checklistIds.length > 0;
  }

  /** 変えた新しい設定 */
  with(changes: NotificationChanges): NotificationSettings {
    return NotificationSettings.restore({ ...this.toSnapshot(), ...changes });
  }

  /** リストを通知する・しない（通知するリストの末尾に足す） */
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
    };
  }
}
