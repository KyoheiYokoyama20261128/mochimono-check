import { normalizeName, toTime, toTimeOrNull, validateId, validateQuantity, validateSortOrder } from './validation';

export type ItemId = string;

/** 永続化用のプレーンな値（Date はコピー） */
export interface ItemSnapshot {
  id: ItemId;
  name: string;
  quantity: number;
  sortOrder: number;
  checkedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateItemParams {
  id: ItemId;
  name: string;
  /** 省略時は 1 */
  quantity?: number;
  sortOrder: number;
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
      t,
      t,
    );
  }

  /** 保存データからの復元（バリデーションのみ。時刻は更新しない） */
  static restore(snapshot: ItemSnapshot): Item {
    return new Item(
      validateId(snapshot.id),
      normalizeName(snapshot.name, ITEM_NAME_LABEL),
      validateQuantity(snapshot.quantity),
      validateSortOrder(snapshot.sortOrder),
      toTimeOrNull(snapshot.checkedAt, 'checkedAt'),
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

  /** 並び順を変えた新インスタンス（Checklist の並べ替えから使う）。値が同じなら自身を返す */
  withSortOrder(sortOrder: number, now: Date): Item {
    const s = validateSortOrder(sortOrder);
    if (s === this.sortOrder) return this;
    return this.copy({ sortOrder: s }, now);
  }

  /** checkedAt = now */
  check(now: Date): Item {
    return this.copy({ checkedAtMs: toTime(now, 'now') }, now);
  }

  /** checkedAt = null */
  uncheck(now: Date): Item {
    return this.copy({ checkedAtMs: null }, now);
  }

  toSnapshot(): ItemSnapshot {
    return {
      id: this.id,
      name: this.name,
      quantity: this.quantity,
      sortOrder: this.sortOrder,
      checkedAt: this.checkedAt,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }

  private copy(
    changes: Partial<{ name: string; quantity: number; sortOrder: number; checkedAtMs: number | null }>,
    now: Date,
  ): Item {
    return new Item(
      this.id,
      changes.name ?? this.name,
      changes.quantity ?? this.quantity,
      changes.sortOrder ?? this.sortOrder,
      changes.checkedAtMs !== undefined ? changes.checkedAtMs : this.checkedAtMs,
      this.createdAtMs,
      toTime(now, 'now'),
    );
  }
}
