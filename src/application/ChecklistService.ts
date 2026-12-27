import { Checklist, resetUndoOf, type ChecklistId, type ResetUndo } from '../domain/checklist/Checklist';
import type {
  ChecklistChangeEvent,
  ChecklistRepository,
  SkippedDataReport,
} from '../domain/checklist/ChecklistRepository';
import { moveChecklist, nextChecklistSortOrder } from '../domain/checklist/checklistOrder';
import { ChecklistNotFoundError } from '../domain/checklist/errors';
import type { WeekdayTableDraft } from '../domain/checklist/weekdayTable';
import type { ItemIconId, ItemId } from '../domain/checklist/Item';
import type { Clock } from '../domain/shared/Clock';
import type { IdGenerator } from '../domain/shared/IdGenerator';
import type { LocalDate } from '../domain/shared/LocalDate';
import { NO_CURRENT_MEMBER, type CurrentMemberProvider } from './CurrentMemberProvider';
import { SerialExecutor } from './SerialExecutor';

/** まとめて足す持ち物1件（addItems。design.md 5.10「AI の候補から追加」） */
export interface ItemDraft {
  name: string;
  quantity: number;
  icon: ItemIconId | null;
  /** 使う曜日（0=日〜6=土）。毎日・日付のときは null */
  weekdays: readonly number[] | null;
  /** 今回だけの持ち物の日付。毎日・曜日のときは null */
  onlyOn: LocalDate | null;
}

/**
 * UI から呼ぶユースケース。「取得 → ドメインのメソッドを呼ぶ → 保存」の段取りだけを行い、業務ルールは書かない。
 * 存在しないリスト ID を指定したときは ChecklistNotFoundError。
 * ドメインのエラー（ValidationError / ItemNotFoundError）と、リポジトリの NewerDataVersionError
 * （保存データがアプリより新しい形式）はそのまま投げる。
 * 共有モードのリポジトリは OfflineError / RemoteServiceError（application/errors.ts）も投げうる。
 */
export class ChecklistService {
  /**
   * @param serial 変更系の操作を1つずつ順番に実行する（取得〜保存の間に別の操作が割り込んで上書きしないように）。
   *   BackupService と同じインスタンスを渡すと、復元とも順番が保証される
   * @param members チェック・リセットした人として記録する操作者（design.md 5.4）。ローカルモードは NO_CURRENT_MEMBER（記録しない）
   */
  constructor(
    private readonly repo: ChecklistRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly serial: SerialExecutor = new SerialExecutor(),
    private readonly members: CurrentMemberProvider = NO_CURRENT_MEMBER,
  ) {}

  listAll(): Promise<Checklist[]> {
    return this.repo.findAll();
  }

  get(id: ChecklistId): Promise<Checklist | null> {
    return this.repo.findById(id);
  }

  /** 新しいリストは一覧の末尾に足す（design.md 5.11） */
  createChecklist(name: string): Promise<Checklist> {
    return this.serial.run(async () => {
      const sortOrder = nextChecklistSortOrder(await this.repo.findAll());
      const checklist = Checklist.create({ id: this.ids.generate(), name, now: this.clock.now(), sortOrder });
      await this.repo.save(checklist);
      return checklist;
    });
  }

  /**
   * 一覧での並べ替え（design.md 5.11）。toIndex は一覧の並びでの移動先。並び順の変わったリストだけを順に保存する
   * （ふつうは1件。間隔が詰まって振り直したときは全部）。見つからない ID は ChecklistNotFoundError
   */
  moveChecklist(id: ChecklistId, toIndex: number): Promise<void> {
    return this.serial.run(async () => {
      const changed = moveChecklist(await this.repo.findAll(), id, toIndex, this.clock.now());
      for (const checklist of changed) await this.repo.save(checklist);
    });
  }

  renameChecklist(id: ChecklistId, name: string): Promise<Checklist> {
    return this.modify(id, (c, now) => c.rename(name, now));
  }

  deleteChecklist(id: ChecklistId): Promise<void> {
    return this.serial.run(() => this.repo.delete(id));
  }

  /**
   * icon は持ち物のアイコン（design.md 5.7）。省略時はアイコンなし。
   * weekdays は使う曜日（0=日〜6=土、design.md 5.9）。省略時・null は毎日。
   * onlyOn は今回だけの持ち物の日付（design.md 5.10）。省略時・null は今回だけでない
   */
  addItem(
    id: ChecklistId,
    name: string,
    quantity: number,
    icon: ItemIconId | null = null,
    weekdays: readonly number[] | null = null,
    onlyOn: LocalDate | null = null,
  ): Promise<Checklist> {
    return this.modify(id, (c, now) =>
      c.addItem({ id: this.ids.generate(), name, quantity, icon, weekdays, onlyOn }, now),
    );
  }

  /**
   * 持ち物をまとめて足し、1回で保存する（design.md 5.10「AI の候補から追加」）。並びは drafts の順で末尾に。
   * 1件でも不正な値があれば ValidationError で、何も保存しない。0件なら保存せずに今のリストを返す
   */
  addItems(id: ChecklistId, drafts: readonly ItemDraft[]): Promise<Checklist> {
    return this.modify(id, (c, now) =>
      drafts.reduce(
        (acc, d) =>
          acc.addItem(
            { id: this.ids.generate(), name: d.name, quantity: d.quantity, icon: d.icon, weekdays: d.weekdays, onlyOn: d.onlyOn },
            now,
          ),
        c,
      ),
    );
  }

  /**
   * undefined の項目は変えない。icon: null はアイコンなし、weekdays: null は曜日の指定なし、
   * onlyOn: null は今回だけでない（design.md 5.10）
   */
  updateItem(
    id: ChecklistId,
    itemId: ItemId,
    changes: {
      name?: string;
      quantity?: number;
      icon?: ItemIconId | null;
      weekdays?: readonly number[] | null;
      onlyOn?: LocalDate | null;
    },
  ): Promise<Checklist> {
    return this.modify(id, (c, now) => c.updateItem(itemId, changes, now));
  }

  /** 時間割の画面の変更を1回で保存する（design.md 5.18）。変更が無ければ保存しない。1件でも不正なら何も保存しない */
  saveWeekdayTable(id: ChecklistId, draft: WeekdayTableDraft): Promise<Checklist> {
    return this.modify(id, (c, now) =>
      c.applyWeekdayTable({ ...draft, additions: draft.additions.map((a) => ({ ...a, id: this.ids.generate() })) }, now),
    );
  }

  removeItem(id: ChecklistId, itemId: ItemId): Promise<Checklist> {
    return this.modify(id, (c, now) => c.removeItem(itemId, now));
  }

  moveItem(id: ChecklistId, itemId: ItemId, toIndex: number): Promise<Checklist> {
    return this.modify(id, (c, now) => c.moveItem(itemId, toIndex, now));
  }

  /**
   * @param onApplied 変更した内容ができたとき（保存の前）に呼ぶ。共有モードは保存の完了を待たずに画面を変える
   *   （design.md 9.13・Q16）ので、効果音などはここで出す。保存に失敗したら Promise が reject される
   */
  toggleItem(id: ChecklistId, itemId: ItemId, onApplied?: (next: Checklist) => void): Promise<Checklist> {
    return this.modify(id, (c, now) => c.toggleItem(itemId, now, this.members.currentMemberId()), onApplied);
  }

  /** 今回だけスキップする（design.md 5.13）。準備OKの数から外し、次のリセットで外れる */
  skipItem(id: ChecklistId, itemId: ItemId): Promise<Checklist> {
    return this.modify(id, (c, now) => c.skipItem(itemId, now, this.members.currentMemberId()));
  }

  /** スキップをやめる（design.md 5.13） */
  unskipItem(id: ChecklistId, itemId: ItemId): Promise<Checklist> {
    return this.modify(id, (c, now) => c.unskipItem(itemId, now));
  }

  /**
   * 全チェックを外し、終わった今回だけの持ち物（日付が day より前）を削除する（design.md 5.10）。
   * day はチェック画面の対象日（UI が now から求める。リセットの確認に出す個数と同じ日で数えるため）
   */
  reset(id: ChecklistId, day: LocalDate): Promise<{ checklist: Checklist; undo: ResetUndo }> {
    let undo: ResetUndo | null = null;
    return this.modify(id, (c, now) => {
      const next = c.reset(now, this.members.currentMemberId(), day);
      undo = resetUndoOf(c, next);
      return next;
    }).then((checklist) => ({ checklist, undo: undo as ResetUndo }));
  }

  /**
   * リセットを元に戻す（design.md 5.12）。その後にリセットされていれば ResetUndoUnavailableError で、何も保存しない
   */
  undoReset(undo: ResetUndo): Promise<Checklist> {
    return this.modify(undo.checklistId, (c, now) => c.undoReset(undo, now));
  }

  /**
   * リストの複製（design.md 5.5）。元のリストを読み、持ち物をコピーした新しいリストを保存して返す。
   * 元のリストは保存しない。元が無ければ ChecklistNotFoundError、名前が不正なら ValidationError
   */
  duplicateChecklist(id: ChecklistId, newName: string): Promise<Checklist> {
    return this.serial.run(async () => {
      const source = await this.repo.findById(id);
      if (source === null) throw new ChecklistNotFoundError(id);
      // 複製したリストは一覧の末尾に足す（design.md 5.11）
      const sortOrder = nextChecklistSortOrder(await this.repo.findAll());
      const copy = source.duplicate(
        { newId: this.ids.generate(), newName, newItemId: () => this.ids.generate(), sortOrder },
        this.clock.now(),
      );
      await this.repo.save(copy);
      return copy;
    });
  }

  /** リポジトリの変更通知を中継する。戻り値は購読解除関数 */
  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void {
    return this.repo.subscribe(listener);
  }

  /** 読み込み時に壊れたデータを読み飛ばしていたら、その報告を1回だけ返す（一覧画面で知らせる） */
  takeSkippedDataReport(): Promise<SkippedDataReport | null> {
    return this.repo.takeSkippedDataReport();
  }

  private modify(
    id: ChecklistId,
    operation: (checklist: Checklist, now: Date) => Checklist,
    onApplied?: (next: Checklist) => void,
  ): Promise<Checklist> {
    return this.serial.run(async () => {
      const current = await this.repo.findById(id);
      if (current === null) throw new ChecklistNotFoundError(id);
      const next = operation(current, this.clock.now());
      onApplied?.(next);
      // 変更がなかった（同じインスタンスが返った）ときは保存しない
      if (next !== current) await this.repo.save(next);
      return next;
    });
  }
}
