import { blankEntryDraft, draftsFromEntries, validateDrafts, type EntryDraft } from '../../domain/info/entryDrafts';
import type { InfoMethod } from '../../domain/info/InfoSource';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import { InfoSourceEntry, type InfoEntryInput } from '../../domain/info/InfoSourceEntry';
import { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import type { Clock } from '../../domain/shared/Clock';
import type { IdGenerator } from '../../domain/shared/IdGenerator';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { CurrentMemberProvider } from '../CurrentMemberProvider';
import { UserFacingError } from '../errors';

/** 確認画面（S9）で直す下書き一式 */
export interface ImportDraft {
  /** 既存の資料の修正・差し替えならその id。新規は null */
  sourceId: string | null;
  title: string;
  method: InfoMethod;
  fileName: string | null;
  period: YearMonthRange;
  entries: EntryDraft[];
  /** 読み取りで AI が書いた注意。無ければ null */
  notes: string | null;
}

/** 下書きを作るときの指定 */
export interface ImportHint {
  period: YearMonthRange;
  title?: string;
  /** 差し替えるときの資料の id */
  replacingSourceId?: string | null;
}

/** 資料が見つからない（相手が削除した） */
export class InfoSourceNotFoundError extends UserFacingError {
  constructor(readonly sourceId: string) {
    super('この資料は削除されました');
  }
}

export interface InfoImportServiceDeps {
  repository: InfoRepository;
  clock: Clock;
  ids: IdGenerator;
  member: CurrentMemberProvider;
}

/**
 * 登録情報の登録（design-advice.md 1.2）。読み取り（ステップ 5）→ 下書き → 確認 → 保存。
 * 読み取り結果を直接は保存せず、必ず確認画面で直した下書きを save する
 */
export class InfoImportService {
  constructor(private readonly deps: InfoImportServiceDeps) {}

  /** 対象期間の既定（来月の1か月） */
  defaultPeriod(): YearMonthRange {
    return YearMonthRange.month(YearMonth.fromDate(this.today()).plusMonths(1));
  }

  /** 手入力用の下書き（空の行が1つ） */
  blankDraft(hint: ImportHint): ImportDraft {
    return {
      sourceId: hint.replacingSourceId ?? null,
      title: hint.title ?? '',
      method: 'manual',
      fileName: null,
      period: hint.period,
      entries: [blankEntryDraft(this.newKey())],
      notes: null,
    };
  }

  /** 保存済みの資料を直すための下書き。無ければ InfoSourceNotFoundError */
  async draftOf(sourceId: string): Promise<ImportDraft> {
    const library = await this.deps.repository.load();
    const item = library.find(sourceId);
    if (item === null) throw new InfoSourceNotFoundError(sourceId);
    const s = item.source;
    return {
      sourceId,
      title: s.title,
      method: s.method,
      fileName: s.fileName,
      period: s.period,
      entries: draftsFromEntries(library.entriesOf(sourceId), () => this.newKey()),
      notes: null,
    };
  }

  /** 行の key（画面の中だけで使う） */
  newKey(): string {
    return this.deps.ids.generate();
  }

  /**
   * 確認画面で直した内容を保存する（新規、または既存の資料の修正・差し替え）。
   * 修正中に相手が資料を消していたら、同じ id で作り直す（保存は明示的な操作なので後勝ち）
   */
  async save(draft: ImportDraft): Promise<InfoSourceEntry> {
    const fields = { title: draft.title, method: draft.method, fileName: draft.fileName, period: draft.period };
    const valid = validateDrafts(draft.entries, draft.period);
    const used = new Set<string>();
    const inputs: InfoEntryInput[] = valid.map((f, i) => {
      const existing = draft.entries[i]?.entryId ?? null;
      // 同じ保存済みの id を2行で使わない（行を複製した場合など）
      const id = existing !== null && !used.has(existing) ? existing : this.deps.ids.generate();
      used.add(id);
      return { ...f, id };
    });
    const actor = this.deps.member.currentMemberId();
    const now = this.deps.clock.now();
    let entry: InfoSourceEntry;
    if (draft.sourceId === null) {
      entry = InfoSourceEntry.create(this.deps.ids.generate(), fields, inputs, actor, now);
    } else {
      const current = (await this.deps.repository.load()).find(draft.sourceId);
      entry =
        current === null
          ? InfoSourceEntry.create(draft.sourceId, fields, inputs, actor, now)
          : current.revise(fields, inputs, actor, now);
    }
    await this.deps.repository.saveSource(entry);
    return entry;
  }

  private today(): LocalDate {
    return LocalDate.fromDate(this.deps.clock.now());
  }
}

