import type { MemberId } from '../household/Member';
import type { LocalDate } from '../shared/LocalDate';
import { ValidationError } from './errors';
import {
  normalizeName,
  normalizeWeekdays,
  sameWeekdays,
  toTime,
  toTimeOrNull,
  validateIconIdOrNull,
  validateId,
  validateMemberIdOrNull,
  validateQuantity,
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
    private readonly createdAtMs: number,
    private readonly updatedAtMs: number,
  ) {
    Object.freeze(this);
  }

  static create(params: CreateItemParams, now: Date): Item {
    const t = toTime(now, 'now');
    return new Item(
      validateId(params.id),
      normalizeName(params.name, ITEM_NAME_LABEL),
      validateQuantity(params.quantity ?? 1),
      validateSortOrder(params.sortOrder),
      null,
      null,
      validateIconIdOrNull(params.icon ?? null),
      normalizeWeekdays(params.weekdays ?? null),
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
    return new Item(
      validateId(snapshot.id),
      normalizeName(snapshot.name, ITEM_NAME_LABEL),
      validateQuantity(snapshot.quantity),
      validateSortOrder(snapshot.sortOrder),
      checkedAtMs,
      checkedBy,
      validateIconIdOrNull(snapshot.icon),
      normalizeWeekdays(snapshot.weekdays),
      toTime(snapshot.createdAt, 'createdAt'),
      toTime(snapshot.updatedAt, 'updatedAt'),
    );
  }

  /** 最後にチェックした時刻。未チェックなら null */
  get checkedAt(): Date | null {
    return this.checkedAtMs === null ? null : new Date(this.checkedAtMs);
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

  /** 使う曜日を変えた新インスタンス（null・空で毎日。5.9）。正規化した値が同じなら自身を返す */
  withWeekdays(weekdays: readonly number[] | null, now: Date): Item {
    const next = normalizeWeekdays(weekdays);
    if (sameWeekdays(next, this.weekdays)) return this;
    return this.copy({ weekdays: next }, now);
  }

  /** 対象日 day に使うか（毎日の持ち物か、曜日がその日の曜日を含む。5.9） */
  isNeededOn(day: LocalDate): boolean {
    return this.weekdays === null || this.weekdays.includes(day.dayOfWeek() as Weekday);
  }

  /** 並び順を変えた新インスタンス（Checklist の並べ替えから使う）。値が同じなら自身を返す */
  withSortOrder(sortOrder: number, now: Date): Item {
    const s = validateSortOrder(sortOrder);
    if (s === this.sortOrder) return this;
    return this.copy({ sortOrder: s }, now);
  }

  /** checkedAt = at、checkedBy = by、updatedAt = at。by は省略時 null（記録なし） */
  check(at: Date, by: MemberId | null = null): Item {
    return this.copy({ checkedAtMs: toTime(at, 'now'), checkedBy: validateMemberIdOrNull(by, 'by') }, at);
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
      this.createdAtMs,
      toTime(now, 'now'),
    );
  }
}
