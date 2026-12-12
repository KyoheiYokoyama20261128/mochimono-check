import type { MemberId } from '../household/Member';
import type { LocalDate } from '../shared/LocalDate';
import { ValidationError } from './errors';
import {
  normalizeName,
  normalizeWeekdays,
  sameLocalDate,
  sameWeekdays,
  toTime,
  toTimeOrNull,
  validateIconIdOrNull,
  validateId,
  validateMemberIdOrNull,
  validateOnlyOnOrNull,
  validateQuantity,
  validateSchedule,
  validateSortOrder,
  type Weekday,
} from './validation';

export type { Weekday } from './validation';

export type ItemId = string;

/** 持ち物アイコンの ID（例 'tshirt'）。画像と一覧は UI 層が持つ（design.md 5.7） */
export type ItemIconId = string;

/** 永続化用のプレーンな値（Date はコピー） */
export interface ItemSnapshot {
  id: ItemId;
  name: string;
  quantity: number;
  sortOrder: number;
  checkedAt: Date | null;
  /** チェックした人（第2段階）。未チェック・記録なしは null */
  checkedBy: MemberId | null;
  /** アイコン（5.7）。なしは null */
  icon: ItemIconId | null;
  /** 使う曜日（0=日〜6=土。5.9）。毎日は null。restore で normalizeWeekdays により検証する */
  weekdays: readonly number[] | null;
  /** 今回だけの持ち物の日付（5.10）。今回だけでなければ null。weekdays と両方は持たない */
  onlyOn: LocalDate | null;
  /** 今回だけスキップした時刻（5.13）。スキップしていないは null */
  skippedAt: Date | null;
  /** スキップした人（第2段階）。スキップしていない・記録なしは null */
  skippedBy: MemberId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateItemParams {
  id: ItemId;
  name: string;
  /** 省略時は 1 */
  quantity?: number;
  sortOrder: number;
  /** 省略時は null（アイコンなし） */
  icon?: ItemIconId | null;
  /** 使う曜日（5.9）。省略時は null（毎日） */
  weekdays?: readonly number[] | null;
  /** 今回だけの持ち物の日付（5.10）。省略時は null。weekdays と両方を指定すると ValidationError */
  onlyOn?: LocalDate | null;
}

const ITEM_NAME_LABEL = '持ち物の名前';

/**
 * 持ち物（エンティティ）。イミュータブルで、変更系メソッドは新しいインスタンスを返す。
 * 「今チェック済みか」はリストの lastResetAt が必要なので Checklist 側で判定する。
 * 日時は内部でミリ秒として持ち、getter は毎回新しい Date を返す（外から書き換えられないように）。
 */
export class Item {
  private constructor(
    readonly id: ItemId,
    readonly name: string,
    readonly quantity: number,
    readonly sortOrder: number,
    private readonly checkedAtMs: number | null,
    /** チェックした人。未チェック・記録なし（第1段階のデータ・ローカルモード）は null */
    readonly checkedBy: MemberId | null,
    /** アイコンの ID（5.7）。形式だけ検証し、一覧にあるかは見ない。なしは null */
    readonly icon: ItemIconId | null,
    /** 使う曜日（0=日〜6=土。昇順・重複なし・1〜6個。5.9）。毎日は null */
    readonly weekdays: readonly Weekday[] | null,
    /** 今回だけの持ち物の日付（5.10。その日だけ使う）。今回だけでなければ null。weekdays と両方が null 以外にはならない */
    readonly onlyOn: LocalDate | null,
    /** 今回だけスキップした時刻（5.13）。「今スキップ中か」はチェックと同じく Checklist 側で判定する */
    private readonly skippedAtMs: number | null,
    /** スキップした人。スキップしていない・記録なしは null */
    readonly skippedBy: MemberId | null,
    private readonly createdAtMs: number,
    private readonly updatedAtMs: number,
  ) {
    Object.freeze(this);
  }

  static create(params: CreateItemParams, now: Date): Item {
    const t = toTime(now, 'now');
    const weekdays = normalizeWeekdays(params.weekdays ?? null);
    const onlyOn = validateOnlyOnOrNull(params.onlyOn ?? null);
    validateSchedule(weekdays, onlyOn);
    return new Item(
      validateId(params.id),
      normalizeName(params.name, ITEM_NAME_LABEL),
      validateQuantity(params.quantity ?? 1),
      validateSortOrder(params.sortOrder),
      null,
      null,
      validateIconIdOrNull(params.icon ?? null),
      weekdays,
      onlyOn,
      null,
      null,
      t,
      t,
    );
  }

  /** 保存データからの復元（バリデーションのみ。時刻は更新しない） */
  static restore(snapshot: ItemSnapshot): Item {
    const checkedAtMs = toTimeOrNull(snapshot.checkedAt, 'checkedAt');
    const checkedBy = validateMemberIdOrNull(snapshot.checkedBy, 'checkedBy');
    if (checkedAtMs === null && checkedBy !== null) {
      throw new ValidationError('チェックしていない持ち物にチェックした人が記録されています', 'checkedBy');
    }
    const weekdays = normalizeWeekdays(snapshot.weekdays);
    const onlyOn = validateOnlyOnOrNull(snapshot.onlyOn);
    validateSchedule(weekdays, onlyOn);
    const skippedAtMs = toTimeOrNull(snapshot.skippedAt, 'skippedAt');
    const skippedBy = validateMemberIdOrNull(snapshot.skippedBy, 'skippedBy');
    if (skippedAtMs === null && skippedBy !== null) {
      throw new ValidationError('スキップしていない持ち物にスキップした人が記録されています', 'skippedBy');
    }
    return new Item(
      validateId(snapshot.id),
      normalizeName(snapshot.name, ITEM_NAME_LABEL),
      validateQuantity(snapshot.quantity),
      validateSortOrder(snapshot.sortOrder),
      checkedAtMs,
      checkedBy,
      validateIconIdOrNull(snapshot.icon),
      weekdays,
      onlyOn,
      skippedAtMs,
      skippedBy,
      toTime(snapshot.createdAt, 'createdAt'),
      toTime(snapshot.updatedAt, 'updatedAt'),
    );
  }

  /** 最後にチェックした時刻。未チェックなら null */
  get checkedAt(): Date | null {
    return this.checkedAtMs === null ? null : new Date(this.checkedAtMs);
  }

  /** 最後に今回だけスキップした時刻（5.13）。スキップしていなければ null */
  get skippedAt(): Date | null {
    return this.skippedAtMs === null ? null : new Date(this.skippedAtMs);
  }

  get createdAt(): Date {
    return new Date(this.createdAtMs);
  }

  get updatedAt(): Date {
    return new Date(this.updatedAtMs);
  }

  /** 「着替え ×3」のような表示文字列（数量1なら名前のみ） */
  get label(): string {
    return this.quantity === 1 ? this.name : `${this.name} ×${this.quantity}`;
  }

  /** 名前を変えた新インスタンス。値が同じなら自身を返す */
  withName(name: string, now: Date): Item {
    const normalized = normalizeName(name, ITEM_NAME_LABEL);
    if (normalized === this.name) return this;
    return this.copy({ name: normalized }, now);
  }

  /** 数量を変えた新インスタンス。値が同じなら自身を返す */
  withQuantity(quantity: number, now: Date): Item {
    const q = validateQuantity(quantity);
    if (q === this.quantity) return this;
    return this.copy({ quantity: q }, now);
  }

  /** アイコンを変えた新インスタンス（null でアイコンなし）。値が同じなら自身を返す */
  withIcon(icon: ItemIconId | null, now: Date): Item {
    const next = validateIconIdOrNull(icon);
    if (next === this.icon) return this;
    return this.copy({ icon: next }, now);
  }

  /**
   * 使う日（曜日と日付）を変えた新インスタンス（5.9・5.10）。weekdays は null・空で毎日、onlyOn は null で今回だけでない。
   * 両方が null 以外なら ValidationError。正規化した値が両方とも同じなら自身を返す
   */
  withSchedule(weekdays: readonly number[] | null, onlyOn: LocalDate | null, now: Date): Item {
    const nextWeekdays = normalizeWeekdays(weekdays);
    const nextOnlyOn = validateOnlyOnOrNull(onlyOn);
    validateSchedule(nextWeekdays, nextOnlyOn);
    if (sameWeekdays(nextWeekdays, this.weekdays) && sameLocalDate(nextOnlyOn, this.onlyOn)) return this;
    return this.copy({ weekdays: nextWeekdays, onlyOn: nextOnlyOn }, now);
  }

  /**
   * 対象日 day に使うか（5.9・5.10）。今回だけの持ち物はその日だけ。
   * それ以外は毎日の持ち物か、曜日がその日の曜日を含むか
   */
  isNeededOn(day: LocalDate): boolean {
    if (this.onlyOn !== null) return this.onlyOn.equals(day);
    return this.weekdays === null || this.weekdays.includes(day.dayOfWeek() as Weekday);
  }

  /**
   * チェック画面に出すか（5.10）。今回だけの持ち物は日付が day のときだけ（ほかの日は隠す）。
   * それ以外は常に出す（曜日の持ち物は使わない日も薄く出す。5.9）
   */
  isShownOn(day: LocalDate): boolean {
    return this.onlyOn === null || this.onlyOn.equals(day);
  }

  /** 終わった今回だけの持ち物か（日付が day より前。次のリセットで削除する。5.10） */
  isExpiredOn(day: LocalDate): boolean {
    return this.onlyOn !== null && this.onlyOn.compareTo(day) < 0;
  }

  /** 並び順を変えた新インスタンス（Checklist の並べ替えから使う）。値が同じなら自身を返す */
  withSortOrder(sortOrder: number, now: Date): Item {
    const s = validateSortOrder(sortOrder);
    if (s === this.sortOrder) return this;
    return this.copy({ sortOrder: s }, now);
  }

  /**
   * checkedAt = at、checkedBy = by、updatedAt = at。by は省略時 null（記録なし）。
   * チェックとスキップは両方は成り立たないので、スキップは外す（5.13）
   */
  check(at: Date, by: MemberId | null = null): Item {
    return this.copy(
      { checkedAtMs: toTime(at, 'now'), checkedBy: validateMemberIdOrNull(by, 'by'), skippedAtMs: null, skippedBy: null },
      at,
    );
  }

  /** 今回だけスキップする（5.13）。skippedAt = at、skippedBy = by、updatedAt = at。チェックは外す */
  skip(at: Date, by: MemberId | null = null): Item {
    return this.copy(
      { skippedAtMs: toTime(at, 'now'), skippedBy: validateMemberIdOrNull(by, 'by'), checkedAtMs: null, checkedBy: null },
      at,
    );
  }

  /** スキップをやめる（skippedAt = null、skippedBy = null） */
  unskip(now: Date): Item {
    return this.copy({ skippedAtMs: null, skippedBy: null }, now);
  }

  /** checkedAt = null、checkedBy = null */
  uncheck(now: Date): Item {
    return this.copy({ checkedAtMs: null, checkedBy: null }, now);
  }

  toSnapshot(): ItemSnapshot {
    return {
      id: this.id,
      name: this.name,
      quantity: this.quantity,
      sortOrder: this.sortOrder,
      checkedAt: this.checkedAt,
      checkedBy: this.checkedBy,
      icon: this.icon,
      weekdays: this.weekdays,
      onlyOn: this.onlyOn,
      skippedAt: this.skippedAt,
      skippedBy: this.skippedBy,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }

  private copy(
    changes: Partial<{
      name: string;
      quantity: number;
      sortOrder: number;
      checkedAtMs: number | null;
      checkedBy: MemberId | null;
      icon: ItemIconId | null;
      weekdays: readonly Weekday[] | null;
      onlyOn: LocalDate | null;
      skippedAtMs: number | null;
      skippedBy: MemberId | null;
    }>,
    now: Date,
  ): Item {
    return new Item(
      this.id,
      changes.name ?? this.name,
      changes.quantity ?? this.quantity,
      changes.sortOrder ?? this.sortOrder,
      changes.checkedAtMs !== undefined ? changes.checkedAtMs : this.checkedAtMs,
      changes.checkedBy !== undefined ? changes.checkedBy : this.checkedBy,
      changes.icon !== undefined ? changes.icon : this.icon,
      changes.weekdays !== undefined ? changes.weekdays : this.weekdays,
      changes.onlyOn !== undefined ? changes.onlyOn : this.onlyOn,
      changes.skippedAtMs !== undefined ? changes.skippedAtMs : this.skippedAtMs,
      changes.skippedBy !== undefined ? changes.skippedBy : this.skippedBy,
      this.createdAtMs,
      toTime(now, 'now'),
    );
  }
}
