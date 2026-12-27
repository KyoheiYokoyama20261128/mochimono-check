import { DomainError, ItemNotFoundError, ResetUndoUnavailableError, ValidationError } from './errors';
import { Item, type ItemIconId, type ItemId, type ItemSnapshot, type Weekday } from './Item';
import {
  NAME_MAX_LENGTH,
  normalizeName,
  toTime,
  toTimeOrNull,
  validateId,
  validateMemberIdOrNull,
  validateSortOrder,
} from './validation';
import { mergeWorkweek } from './weekdayTable';
import type { MemberId } from '../household/Member';
import type { LocalDate } from '../shared/LocalDate';
import { normalizeForMatching } from '../shared/normalizeForMatching';

export type ChecklistId = string;

/** 永続化用のプレーンな値（Date はコピー、items は並び順どおり） */
export interface ChecklistSnapshot {
  id: ChecklistId;
  name: string;
  lastResetAt: Date | null;
  /** 最後にリセットした人（第2段階）。リセットしていない・記録なしは null */
  lastResetBy: MemberId | null;
  /** 一覧での並び順（5.11） */
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  items: ItemSnapshot[];
}

/** 「いつ・誰が」。by が null は記録なし（第1段階のデータ・ローカルモード・退会したメンバー） */
export interface ActionRecord {
  at: Date;
  by: MemberId | null;
}

/** sortOrder の採番間隔（5.2） */
export const SORT_ORDER_STEP = 1000;

const CHECKLIST_NAME_LABEL = 'リスト名';

/** 複製の既定の名前の末尾（5.5） */
export const DUPLICATE_NAME_SUFFIX = 'のコピー';

/**
 * 複製の既定の名前（5.5）。「旅行」→「旅行のコピー」。
 * リスト名の上限（30文字、コードポイント単位で数える）に収まるよう、元の名前の末尾を切り詰める
 */
export function defaultDuplicateName(name: string): string {
  const suffixLength = [...DUPLICATE_NAME_SUFFIX].length;
  const base = [...name.trim()].slice(0, NAME_MAX_LENGTH - suffixLength).join('');
  return `${base}${DUPLICATE_NAME_SUFFIX}`;
}

/** lastResetAt より後の時刻ならその値（ミリ秒）、無い・古いなら null（6.1・5.13） */
function validTime(at: Date | null, lastResetAtMs: number | null): number | null {
  const ms = at === null ? null : at.getTime();
  return isCheckValid(ms, lastResetAtMs) ? ms : null;
}

/**
 * チェック済みかの判定（6.1）。
 * checkedAt が lastResetAt より後のときだけ有効。同時刻（<=）は無効。日付による自動リセットはしない。
 */
function isCheckValid(checkedAtMs: number | null, lastResetAtMs: number | null): boolean {
  if (checkedAtMs === null) return false;
  if (lastResetAtMs !== null && checkedAtMs <= lastResetAtMs) return false;
  return true;
}

/** 時間割の画面で保存する変更（design.md 5.18）。weekdayTableDraft の結果に、足す持ち物の ID を付けたもの */
export interface WeekdayTableChanges {
  readonly updates: readonly { itemId: ItemId; workweek: readonly Weekday[] }[];
  readonly additions: readonly { id: ItemId; name: string; icon: ItemIconId | null; weekdays: readonly Weekday[] }[];
  readonly removals: readonly ItemId[];
}

function someWeekdays(weekdays: readonly Weekday[]): readonly Weekday[] {
  if (weekdays.length === 0) throw new ValidationError('使う曜日を選んでください', 'weekdays');
  return weekdays;
}

/**
 * リセットを元に戻すための記録（5.12）。resetUndoOf でリセット前後のリストから作り、Checklist.undoReset に渡す
 */
export interface ResetUndo {
  readonly checklistId: ChecklistId;
  /** このリセットで入れた lastResetAt（この後に別のリセットがあったかを見分ける） */
  readonly resetAt: Date;
  /** リセット前の lastResetAt / lastResetBy */
  readonly previousResetAt: Date | null;
  readonly previousResetBy: MemberId | null;
  /** このリセットで削除した終わった今回だけの持ち物（5.10） */
  readonly removedItems: readonly Item[];
}

/** リセット前（before）とリセット後（after = before.reset(...)）のリストから、元に戻すための記録を作る（5.12） */
export function resetUndoOf(before: Checklist, after: Checklist): ResetUndo {
  if (before.id !== after.id) throw new DomainError('リセットの前後で別のリストです');
  const resetAt = after.lastResetAt;
  if (resetAt === null) throw new DomainError('リセットしていないリストです');
  const kept = new Set(after.items.map((i) => i.id));
  return {
    checklistId: before.id,
    resetAt,
    previousResetAt: before.lastResetAt,
    previousResetBy: before.lastResetBy,
    removedItems: before.items.filter((i) => !kept.has(i.id)),
  };
}

function sortItems(items: readonly Item[]): Item[] {
  // Array.prototype.sort は安定ソート
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * 持ち物リスト（集約ルート）。イミュータブルで、操作メソッドは新しい Checklist を返す。
 * 現在時刻は `now` 引数で受け取る。
 */
export class Checklist {
  /** 並び順どおりの持ち物 */
  readonly items: readonly Item[];

  private constructor(
    readonly id: ChecklistId,
    readonly name: string,
    items: readonly Item[],
    private readonly lastResetAtMs: number | null,
    /** 最後にリセットした人。リセットしていない・記録なしは null */
    readonly lastResetBy: MemberId | null,
    /** 一覧（S1）での並び順。昇順に並べる（5.11。checklistOrder.ts） */
    readonly sortOrder: number,
    private readonly createdAtMs: number,
    private readonly updatedAtMs: number,
  ) {
    this.items = Object.freeze([...items]);
    Object.freeze(this);
  }

  /** 新規作成。名前をバリデーション */
  /** 新規作成。sortOrder は一覧での並び順（省略時 SORT_ORDER_STEP。ChecklistService は末尾の値を渡す。5.11） */
  static create(params: { id: ChecklistId; name: string; now: Date; sortOrder?: number }): Checklist {
    const t = toTime(params.now, 'now');
    return new Checklist(
      validateId(params.id),
      normalizeName(params.name, CHECKLIST_NAME_LABEL),
      [],
      null,
      null,
      validateSortOrder(params.sortOrder ?? SORT_ORDER_STEP),
      t,
      t,
    );
  }

  /** 保存データからの復元（バリデーションのみ、時刻は更新しない）。持ち物は sortOrder 順に並べる */
  static restore(snapshot: ChecklistSnapshot): Checklist {
    if (!Array.isArray(snapshot.items)) throw new ValidationError('持ち物の形式が不正です', 'items');
    const items = snapshot.items.map((s) => Item.restore(s));
    const ids = new Set(items.map((i) => i.id));
    if (ids.size !== items.length) throw new ValidationError('持ち物の ID が重複しています', 'items');
    const lastResetAtMs = toTimeOrNull(snapshot.lastResetAt, 'lastResetAt');
    const lastResetBy = validateMemberIdOrNull(snapshot.lastResetBy, 'lastResetBy');
    if (lastResetAtMs === null && lastResetBy !== null) {
      throw new ValidationError('リセットしていないリストにリセットした人が記録されています', 'lastResetBy');
    }
    return new Checklist(
      validateId(snapshot.id),
      normalizeName(snapshot.name, CHECKLIST_NAME_LABEL),
      sortItems(items),
      lastResetAtMs,
      lastResetBy,
      validateSortOrder(snapshot.sortOrder),
      toTime(snapshot.createdAt, 'createdAt'),
      toTime(snapshot.updatedAt, 'updatedAt'),
    );
  }

  /** 最後にリセットした時刻 */
  get lastResetAt(): Date | null {
    return this.lastResetAtMs === null ? null : new Date(this.lastResetAtMs);
  }

  get createdAt(): Date {
    return new Date(this.createdAtMs);
  }

  /** リスト自体（名前・リセット・持ち物の追加/削除・並び順）の更新日時 */
  get updatedAt(): Date {
    return new Date(this.updatedAtMs);
  }

  // ---- 変更系 ----

  /** 名前変更。同じ名前なら自身を返す */
  rename(name: string, now: Date): Checklist {
    const normalized = normalizeName(name, CHECKLIST_NAME_LABEL);
    if (normalized === this.name) return this;
    return this.copy({ name: normalized }, now);
  }

  /** 一覧での並び順を変える（5.11）。同じ値なら自身 */
  withSortOrder(sortOrder: number, now: Date): Checklist {
    const value = validateSortOrder(sortOrder);
    if (value === this.sortOrder) return this;
    return this.copy({ sortOrder: value }, now);
  }

  /**
   * 末尾に持ち物を追加（sortOrder は末尾 + 1000）。icon は省略時 null（5.7）、weekdays は省略時 null＝毎日（5.9）、
   * onlyOn は省略時 null（今回だけでない。5.10）
   */
  addItem(
    params: {
      id: ItemId;
      name: string;
      quantity?: number;
      icon?: ItemIconId | null;
      weekdays?: readonly number[] | null;
      onlyOn?: LocalDate | null;
    },
    now: Date,
  ): Checklist {
    if (this.items.some((i) => i.id === params.id)) {
      throw new DomainError(`持ち物の ID が重複しています（${params.id}）`);
    }
    const last = this.items[this.items.length - 1];
    const sortOrder = last === undefined ? SORT_ORDER_STEP : last.sortOrder + SORT_ORDER_STEP;
    const item = Item.create({ ...params, sortOrder }, now);
    return this.copy({ items: [...this.items, item] }, now);
  }

  /**
   * 持ち物の名前・数量・アイコン・使う日を変更（リストの updatedAt は変えず、持ち物の updatedAt だけ更新）。
   * undefined の項目は変えない。icon: null はアイコンなし（5.7）、weekdays: null は曜日の指定なし（5.9）、
   * onlyOn: null は今回だけでない（5.10）。weekdays か onlyOn の片方だけを指定したときは、もう片方は今の値のまま。
   * 曜日と日付の両方が null 以外になると ValidationError
   */
  updateItem(
    itemId: ItemId,
    changes: {
      name?: string;
      quantity?: number;
      icon?: ItemIconId | null;
      weekdays?: readonly number[] | null;
      onlyOn?: LocalDate | null;
    },
    now: Date,
  ): Checklist {
    const current = this.getItem(itemId);
    let next = current;
    if (changes.name !== undefined) next = next.withName(changes.name, now);
    if (changes.quantity !== undefined) next = next.withQuantity(changes.quantity, now);
    if (changes.icon !== undefined) next = next.withIcon(changes.icon, now);
    if (changes.weekdays !== undefined || changes.onlyOn !== undefined) {
      next = next.withSchedule(
        changes.weekdays !== undefined ? changes.weekdays : next.weekdays,
        changes.onlyOn !== undefined ? changes.onlyOn : next.onlyOn,
        now,
      );
    }
    if (next === current) return this;
    return this.replaceItem(next);
  }

  /** 持ち物を削除 */
  removeItem(itemId: ItemId, now: Date): Checklist {
    this.getItem(itemId);
    return this.copy({ items: this.items.filter((i) => i.id !== itemId) }, now);
  }

  /**
   * 時間割の画面（design.md 5.18）の変更をまとめて反映する。updates は月〜金だけを置き換え、土日は今の曜日を残す。
   * 使う曜日が無くなる更新・追加は ValidationError（曜日なし＝毎日になるのを防ぐ）。
   * 画面を開いているあいだに消された持ち物の updates / removals は無視する。変わらなければ自身を返す
   */
  applyWeekdayTable(changes: WeekdayTableChanges, now: Date): Checklist {
    const exists = (id: ItemId) => this.items.some((i) => i.id === id);
    let next = changes.removals.filter(exists).reduce<Checklist>((c, id) => c.removeItem(id, now), this);
    for (const { itemId, workweek } of changes.updates) {
      const current = next.items.find((i) => i.id === itemId);
      if (current === undefined) continue;
      next = next.updateItem(itemId, { weekdays: someWeekdays(mergeWorkweek(current.weekdays, workweek)), onlyOn: null }, now);
    }
    return changes.additions.reduce((c, a) => c.addItem({ ...a, weekdays: someWeekdays(a.weekdays) }, now), next);
  }

  /**
   * 並べ替え（指定位置へ移動）。toIndex は範囲外なら先頭／末尾に丸める。
   * 移動した持ち物に前後の中間の sortOrder を入れ、前後の差が 1 未満なら全体を 1000 刻みで振り直す。
   */
  moveItem(itemId: ItemId, toIndex: number, now: Date): Checklist {
    if (!Number.isInteger(toIndex)) throw new ValidationError('移動先の位置が不正です', 'toIndex');
    const fromIndex = this.indexOf(itemId);
    const target = Math.min(Math.max(toIndex, 0), this.items.length - 1);
    if (target === fromIndex) return this;

    const moving = this.items[fromIndex] as Item;
    const rest = this.items.filter((i) => i.id !== itemId);
    const prev = rest[target - 1];
    const next = rest[target];

    let items: Item[];
    if (prev !== undefined && next !== undefined && next.sortOrder - prev.sortOrder < 1) {
      const ordered = [...rest.slice(0, target), moving, ...rest.slice(target)];
      items = ordered.map((item, i) => item.withSortOrder((i + 1) * SORT_ORDER_STEP, now));
    } else {
      let sortOrder: number;
      if (prev !== undefined && next !== undefined) sortOrder = (prev.sortOrder + next.sortOrder) / 2;
      else if (prev !== undefined) sortOrder = prev.sortOrder + SORT_ORDER_STEP;
      else if (next !== undefined) sortOrder = next.sortOrder - SORT_ORDER_STEP;
      else sortOrder = SORT_ORDER_STEP;
      const moved = moving.withSortOrder(sortOrder, now);
      items = [...rest.slice(0, target), moved, ...rest.slice(target)];
    }
    return this.copy({ items }, now);
  }

  /**
   * 消し込み／解除の切り替え。数量付きでも1回で全部チェック済みになる。
   * チェック時刻は max(now, lastResetAt + 1ms)。端末の時計が遅れて now <= lastResetAt でも
   * タップしたらチェック済みになるようにする（6.1）。
   * by はチェックした人（9.6）。外すときは checkedBy も null に戻る。
   * by を省略できるのはローカルモードとテストのため（ChecklistService は常に明示的に渡す）
   */
  toggleItem(itemId: ItemId, now: Date, by: MemberId | null = null): Checklist {
    const item = this.getItem(itemId);
    if (this.isItemChecked(itemId)) return this.replaceItem(item.uncheck(now));
    // スキップ中の持ち物はスキップをやめてチェック済みにする（「やっぱり持って行く」。5.13）
    return this.replaceItem(item.check(new Date(this.actionTimeMs(now)), by));
  }

  /**
   * 今回だけスキップする（5.13）。準備OKの数から外し、次のリセットで外れる。チェック済みならチェックは外れる。
   * 時刻はチェックと同じく max(now, lastResetAt + 1ms)。すでにスキップ中なら同じインスタンス
   */
  skipItem(itemId: ItemId, now: Date, by: MemberId | null = null): Checklist {
    const item = this.getItem(itemId);
    if (this.isSkipped(item)) return this;
    return this.replaceItem(item.skip(new Date(this.actionTimeMs(now)), by));
  }

  /** スキップをやめる（5.13）。スキップ中でなければ同じインスタンス */
  unskipItem(itemId: ItemId, now: Date): Checklist {
    const item = this.getItem(itemId);
    if (!this.isSkipped(item)) return this;
    return this.replaceItem(item.unskip(now));
  }

  /**
   * 全チェックを外す（lastResetBy = by）。チェックのために持ち物は書き換えない。
   * lastResetAt = max(now, 全持ち物の checkedAt)。相手の端末の時計が進んでいた・時計を戻す前のチェックなど、
   * checkedAt が now より未来の持ち物も必ず未チェックになるようにする（6.1）。updatedAt は now。
   * 対象日 day を渡すと、終わった今回だけの持ち物（expiredItems(day)）も削除する（5.10）。
   * lastResetAt は削除する前の全持ち物から求める。day を省略したときは削除しない
   */
  reset(now: Date, by: MemberId | null = null, day: LocalDate | null = null): Checklist {
    let lastResetAtMs = toTime(now, 'now');
    // スキップ（5.13）もリセットで外れるよう、skippedAt も含めて最大にする
    for (const item of this.items) {
      for (const at of [item.checkedAt, item.skippedAt]) {
        if (at !== null && at.getTime() > lastResetAtMs) lastResetAtMs = at.getTime();
      }
    }
    const items = day === null ? this.items : this.items.filter((i) => !i.isExpiredOn(day));
    return this.copy({ lastResetAtMs, lastResetBy: validateMemberIdOrNull(by, 'by'), items }, now);
  }

  /**
   * リセットを元に戻す（5.12）。今の lastResetAt が undo.resetAt と同じ（その後にリセットされていない）ときだけ、
   * lastResetAt / lastResetBy をリセット前の値に戻し、そのリセットで削除した今回だけの持ち物のうち今のリストに
   * 無いものを足す（sortOrder 順）。リセットのあとにしたチェックはそのまま残る。updatedAt は now。
   * その後にリセットされていれば ResetUndoUnavailableError、別のリストの記録なら DomainError
   */
  undoReset(undo: ResetUndo, now: Date): Checklist {
    if (undo.checklistId !== this.id) throw new DomainError('別のリストのリセットは元に戻せません');
    if (this.lastResetAtMs !== undo.resetAt.getTime()) throw new ResetUndoUnavailableError();
    const present = new Set(this.items.map((i) => i.id));
    const restored = undo.removedItems.filter((i) => !present.has(i.id));
    const previousMs = undo.previousResetAt === null ? null : toTime(undo.previousResetAt, 'previousResetAt');
    return this.copy(
      {
        lastResetAtMs: previousMs,
        lastResetBy: previousMs === null ? null : validateMemberIdOrNull(undo.previousResetBy, 'previousResetBy'),
        items: restored.length === 0 ? this.items : sortItems([...this.items, ...restored]),
      },
      now,
    );
  }

  /**
   * 複製（5.5）。持ち物の名前・数量・アイコン・使う日（曜日・日付）・並び順（sortOrder）をコピーした新しいリストを返す。
   * 元のリストは変わらない。日付が過ぎた今回だけの持ち物もコピーする（複製先の次のリセットで消える。5.10）。
   * ID はリスト・持ち物とも新しく採番（newItemId を持ち物の数だけ呼ぶ）。チェック・リセットはすべて無し（「誰が」も null）。
   * createdAt / updatedAt はリスト・持ち物とも now。名前は create と同じルールで検証する
   */
  duplicate(
    params: { newId: ChecklistId; newName: string; newItemId: () => ItemId; sortOrder?: number },
    now: Date,
  ): Checklist {
    const t = toTime(now, 'now');
    const id = validateId(params.newId);
    const name = normalizeName(params.newName, CHECKLIST_NAME_LABEL);
    const items = this.items.map((item) =>
      Item.create(
        {
          id: params.newItemId(),
          name: item.name,
          quantity: item.quantity,
          icon: item.icon,
          weekdays: item.weekdays,
          onlyOn: item.onlyOn,
          sortOrder: item.sortOrder,
        },
        now,
      ),
    );
    const ids = new Set(items.map((i) => i.id));
    if (ids.size !== items.length) throw new DomainError('持ち物の ID が重複しています');
    // 並び順は ChecklistService が末尾の値を渡す（省略時は元と同じ値。5.11）
    return new Checklist(id, name, items, null, null, validateSortOrder(params.sortOrder ?? this.sortOrder), t, t);
  }

  // ---- 問い合わせ ----

  /** 指定の持ち物。なければ ItemNotFoundError */
  getItem(itemId: ItemId): Item {
    return this.items[this.indexOf(itemId)] as Item;
  }

  /** 現在チェック済みか（6.1 のルール） */
  isItemChecked(itemId: ItemId): boolean {
    return this.isChecked(this.getItem(itemId));
  }

  /** 今回だけスキップ中か（5.13。チェックと同じく lastResetAt より後のスキップだけ） */
  isItemSkipped(itemId: ItemId): boolean {
    return this.isSkipped(this.getItem(itemId));
  }

  /** スキップ中の持ち物の数（リセットで外れる数。リセットボタンを押せるかに使う。5.13） */
  allSkippedCount(): number {
    return this.items.filter((i) => this.isSkipped(i)).length;
  }

  /** その持ち物が今スキップ中なら、そのスキップの記録（いつ・誰が）。でなければ null */
  skipOf(itemId: ItemId): ActionRecord | null {
    const item = this.getItem(itemId);
    if (!this.isSkipped(item)) return null;
    return { at: item.skippedAt as Date, by: item.skippedBy };
  }

  /** 対象日 day に使う持ち物か（毎日の持ち物か、曜日がその日の曜日を含むか、日付がその日。design.md 5.9・5.10） */
  isItemNeededOn(itemId: ItemId, day: LocalDate): boolean {
    return this.getItem(itemId).isNeededOn(day);
  }

  /** 対象日に使う持ち物の数（進捗「3 / 7」の分母。design.md 5.9） */
  neededCount(day: LocalDate): number {
    return this.neededItems(day).length;
  }

  /** 対象日に使う持ち物のうちチェック済みの数。対象日に使わない持ち物はチェックしても数えない（design.md 5.9） */
  checkedCount(day: LocalDate): number {
    return this.neededItems(day).filter((i) => this.isChecked(i)).length;
  }

  /** 対象日に関係なく、チェック済みの持ち物の数（リセットで外れる数。リセットボタン・確認の文言に使う。design.md 5.9） */
  allCheckedCount(): number {
    return this.items.filter((i) => this.isChecked(i)).length;
  }

  /** 対象日に使う持ち物を全部消し込み済みか（対象日に使う持ち物が0件のときは false。design.md 5.9） */
  isReady(day: LocalDate): boolean {
    const needed = this.neededItems(day);
    return needed.length > 0 && needed.every((i) => this.isChecked(i));
  }

  /**
   * 対象日 day に準備OKになった時刻（準備OKでなければ null）。使う持ち物のチェックとスキップのうちいちばん新しい時刻。
   * 使わない持ち物のチェックは数えない。したくタイマーに間に合ったかの判定に使う（design.md 5.19）
   */
  readyAt(day: LocalDate): Date | null {
    if (!this.isReady(day)) return null;
    const times = this.items
      .filter((i) => i.isNeededOn(day))
      .map((i) => (this.isSkipped(i) ? (i.skippedAt as Date) : (i.checkedAt as Date)).getTime());
    return new Date(Math.max(...times));
  }

  /**
   * 対象日に使う持ち物のうち、まだチェックしていないもの（並び順どおり）。
   * 一覧のカードの「あと：帽子、水筒」に使う（design.md 4.1・5.9）
   */
  uncheckedItems(day: LocalDate): Item[] {
    return this.neededItems(day).filter((i) => !this.isChecked(i));
  }

  /**
   * チェック画面に並べる持ち物（並び順どおり。design.md 5.10）。今回だけの持ち物は日付が day のものだけ。
   * 曜日の持ち物は使わない日も含む（薄く出す。5.9）
   */
  itemsShownOn(day: LocalDate): Item[] {
    return this.items.filter((i) => i.isShownOn(day));
  }

  /** チェック画面に並べる持ち物のうち、対象日に使うもの（スキップ中も含む。design.md 5.18「たたむ」） */
  itemsNeededOn(day: LocalDate): Item[] {
    return this.itemsShownOn(day).filter((i) => i.isNeededOn(day));
  }

  /** チェック画面に並べる持ち物のうち、曜日が対象日に当たらないもの（たたむ対象。チェックの有無では変えない。design.md 5.18） */
  itemsNotNeededOn(day: LocalDate): Item[] {
    return this.itemsShownOn(day).filter((i) => !i.isNeededOn(day));
  }

  /** 終わっていない持ち物（並び順どおり。日付が day より前の今回だけの持ち物を除く）。文章で送る（5.8）に使う */
  currentItems(day: LocalDate): Item[] {
    return this.items.filter((i) => !i.isExpiredOn(day));
  }

  /** 終わった今回だけの持ち物（日付が day より前。並び順どおり）。次のリセットで削除される（design.md 5.10） */
  expiredItems(day: LocalDate): Item[] {
    return this.items.filter((i) => i.isExpiredOn(day));
  }

  /** 曜日か日付の付いた持ち物があるか（チェック画面に対象日を出すか。design.md 5.9・5.10） */
  hasScheduledItems(): boolean {
    return this.items.some((i) => i.weekdays !== null || i.onlyOn !== null);
  }

  /**
   * 同じ名前の持ち物があるか（design.md 2.2・4.1 D2）。表記ゆれ（全角・半角、カタカナ・ひらがな、空白、英字の大小）は
   * 区別しない。exceptItemId の持ち物は比べない（編集中の自分）。空の名前は false。
   * 知らせるためだけに使い、追加・変更は止めない
   */
  hasItemNamed(name: string, exceptItemId?: ItemId): boolean {
    const key = normalizeForMatching(name);
    if (key === '') return false;
    return this.items.some((i) => i.id !== exceptItemId && normalizeForMatching(i.name) === key);
  }

  /**
   * 同じ名前（hasItemNamed と同じ比べ方）で、対象日 day に使う持ち物があるか（design.md 5.10「AI の候補から追加」）。
   * 曜日が違う持ち物・ほかの日の今回だけの持ち物は数えない。空の名前は false。
   * AI の候補のうち、その日の持ち物にもうあるものの印に使う（追加は止めない）
   */
  hasItemNeededOn(name: string, day: LocalDate): boolean {
    const key = normalizeForMatching(name);
    if (key === '') return false;
    return this.items.some((i) => i.isNeededOn(day) && normalizeForMatching(i.name) === key);
  }

  /**
   * 最後のチェック（いつ・誰が）。チェック済みの持ち物のうち checkedAt が最大のもの。
   * 同時刻なら並び順で先の持ち物。1件もなければ null
   */
  lastChecked(): ActionRecord | null {
    let latest: Item | null = null;
    for (const item of this.items) {
      if (!this.isChecked(item)) continue;
      if (latest === null || (item.checkedAt as Date).getTime() > (latest.checkedAt as Date).getTime()) {
        latest = item;
      }
    }
    return latest === null ? null : { at: latest.checkedAt as Date, by: latest.checkedBy };
  }

  /** 最終チェック日時。チェック済みの持ち物の checkedAt の最大値。1件もなければ null */
  lastCheckedAt(): Date | null {
    return this.lastChecked()?.at ?? null;
  }

  /**
   * いま有効なチェック・スキップのうち、いちばん新しい時刻（design.md 5.16）。リセットより前の古いものは数えない。
   * 1件もなければ null
   */
  lastActionAt(): Date | null {
    let latest: number | null = null;
    for (const item of this.items) {
      for (const at of [this.isChecked(item) ? item.checkedAt : null, this.isSkipped(item) ? item.skippedAt : null]) {
        if (at !== null && (latest === null || at.getTime() > latest)) latest = at.getTime();
      }
    }
    return latest === null ? null : new Date(latest);
  }

  /**
   * 前回の準備のままか（design.md 5.16・Q27）。いちばん新しいチェック・スキップ（lastActionAt）が roundStart
   * （チェック画面の対象日の区切り。前の日の12時。targetDateStartTime）より前なら true。チェックもスキップもなければ false。
   * 表示と案内だけに使い、チェックは外さない（自動でリセットしない。Q1）
   */
  isFromEarlierRound(roundStart: Date): boolean {
    const last = this.lastActionAt();
    return last !== null && last.getTime() < toTime(roundStart, 'roundStart');
  }

  /**
   * 画面に出す準備OKか（design.md 5.16）。対象日 day に使う持ち物が全部チェック済み（isReady）で、前回の準備のまま
   * （isFromEarlierRound(roundStart)）でない。バナー・一覧の印・効果音・スタンプ・シートを開く判定に使う
   */
  isReadyThisRound(day: LocalDate, roundStart: Date): boolean {
    return this.isReady(day) && !this.isFromEarlierRound(roundStart);
  }

  /** 最後のリセット（いつ・誰が）。リセットしていなければ null */
  lastReset(): ActionRecord | null {
    return this.lastResetAtMs === null ? null : { at: new Date(this.lastResetAtMs), by: this.lastResetBy };
  }

  /**
   * その持ち物が今チェック済みなら、そのチェックの記録。未チェック・リセット前の古いチェックなら null。
   * 持ち物がなければ ItemNotFoundError
   */
  checkOf(itemId: ItemId): ActionRecord | null {
    const item = this.getItem(itemId);
    if (!this.isChecked(item)) return null;
    return { at: item.checkedAt as Date, by: item.checkedBy };
  }

  /** 永続化用のプレーンオブジェクト */
  toSnapshot(): ChecklistSnapshot {
    return {
      id: this.id,
      name: this.name,
      lastResetAt: this.lastResetAt,
      lastResetBy: this.lastResetBy,
      sortOrder: this.sortOrder,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      items: this.items.map((i) => i.toSnapshot()),
    };
  }

  // ---- private ----

  /** 対象日に使う持ち物のうち、今回だけスキップしていないもの（数える系の元。5.9・5.13） */
  private neededItems(day: LocalDate): Item[] {
    return this.items.filter((i) => i.isNeededOn(day) && !this.isSkipped(i));
  }

  /**
   * チェックが有効か（6.1）。スキップも有効でスキップの方が後なら、チェックは無効（5.13。
   * ふつうは skip / check が互いを外すので両方は有効にならない。古いアプリが保存したときだけ起きる）
   */
  private isChecked(item: Item): boolean {
    const checked = validTime(item.checkedAt, this.lastResetAtMs);
    if (checked === null) return false;
    const skipped = validTime(item.skippedAt, this.lastResetAtMs);
    return skipped === null || checked >= skipped;
  }

  /** 今回だけスキップが有効か（5.13）。チェックと同じく lastResetAt より後のときだけ。チェックの方が後（同時刻も）なら無効 */
  private isSkipped(item: Item): boolean {
    const skipped = validTime(item.skippedAt, this.lastResetAtMs);
    if (skipped === null) return false;
    const checked = validTime(item.checkedAt, this.lastResetAtMs);
    return checked === null || skipped > checked;
  }

  /** 操作の時刻。端末の時計が遅れて now <= lastResetAt でも、lastResetAt より後になるようにする（6.1） */
  private actionTimeMs(now: Date): number {
    const nowMs = toTime(now, 'now');
    return this.lastResetAtMs !== null && nowMs <= this.lastResetAtMs ? this.lastResetAtMs + 1 : nowMs;
  }

  private indexOf(itemId: ItemId): number {
    const index = this.items.findIndex((i) => i.id === itemId);
    if (index < 0) throw new ItemNotFoundError(itemId);
    return index;
  }

  /** 持ち物1件の差し替え（持ち物だけの変更なのでリストの updatedAt は変えない） */
  private replaceItem(item: Item): Checklist {
    return new Checklist(
      this.id,
      this.name,
      this.items.map((i) => (i.id === item.id ? item : i)),
      this.lastResetAtMs,
      this.lastResetBy,
      this.sortOrder,
      this.createdAtMs,
      this.updatedAtMs,
    );
  }

  private copy(
    changes: Partial<{
      name: string;
      items: readonly Item[];
      lastResetAtMs: number | null;
      lastResetBy: MemberId | null;
      sortOrder: number;
    }>,
    now: Date,
  ): Checklist {
    return new Checklist(
      this.id,
      changes.name ?? this.name,
      changes.items ?? this.items,
      changes.lastResetAtMs !== undefined ? changes.lastResetAtMs : this.lastResetAtMs,
      changes.lastResetBy !== undefined ? changes.lastResetBy : this.lastResetBy,
      changes.sortOrder ?? this.sortOrder,
      this.createdAtMs,
      toTime(now, 'now'),
    );
  }
}
