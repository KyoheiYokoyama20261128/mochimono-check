import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { InfoEntry, normalizeEntryFields, type InfoEntryFields } from './InfoEntry';
import { InfoSource, normalizeSourceFields, type InfoSourceFields } from './InfoSource';
import type { YearMonthRange } from './YearMonth';

/** 資料1件の項目の上限 */
export const INFO_ENTRIES_MAX = 400;

/** 保存する項目1件の入力（id は呼び出し側が採番する。修正では既存の id を渡す） */
export interface InfoEntryInput extends InfoEntryFields {
  id: string;
}

/** 項目の日付・月が資料の対象期間に入っているか確かめる */
export function assertInPeriod(f: InfoEntryFields, period: YearMonthRange, index: number): void {
  if (f.date !== null && !period.contains(f.date)) {
    throw new ValidationError(`${index + 1}行目の日付が対象期間に入っていません`, 'date');
  }
  if (f.month !== null && !period.contains(f.month)) {
    throw new ValidationError(`${index + 1}行目の月が対象期間に入っていません`, 'month');
  }
}

/**
 * 資料1件とその項目（値オブジェクト。保存・置き換えの単位。design-advice.md 1.1）
 */
export class InfoSourceEntry {
  private constructor(
    readonly source: InfoSource,
    readonly entries: readonly InfoEntry[],
  ) {
    Object.freeze(this);
  }

  /** 新しい資料を作る。項目の position は渡された順に振り直す */
  static create(id: string, fields: InfoSourceFields, entries: readonly InfoEntryInput[], actor: MemberId | null, now: Date): InfoSourceEntry {
    const source = InfoSource.restore({ ...normalizeSourceFields(fields), id, createdBy: actor, updatedBy: actor, createdAt: now, updatedAt: now });
    return InfoSourceEntry.build(source, entries, null, now);
  }

  /** 保存済みのデータから作る（期間・件数・所属を確かめる） */
  static restore(source: InfoSource, entries: readonly InfoEntry[]): InfoSourceEntry {
    if (entries.length > INFO_ENTRIES_MAX) throw new ValidationError(`項目は${INFO_ENTRIES_MAX}件までです`, 'entries');
    const ids = new Set<string>();
    entries.forEach((e, i) => {
      if (e.sourceId !== source.id) throw new ValidationError('項目の資料が違います', 'sourceId');
      if (ids.has(e.id)) throw new ValidationError('項目の ID が重複しています', 'entries');
      ids.add(e.id);
      assertInPeriod(e, source.period, i);
    });
    return new InfoSourceEntry(source, Object.freeze([...entries].sort((a, b) => a.position - b.position)));
  }

  /**
   * 確認画面で直した内容で作り直す（修正・差し替え）。id・作成者・作成日時は保つ。
   * 同じ id の項目は中身が変わっていなければ日時もそのまま
   */
  revise(fields: InfoSourceFields, entries: readonly InfoEntryInput[], actor: MemberId | null, now: Date): InfoSourceEntry {
    const source = InfoSource.restore({
      ...normalizeSourceFields(fields),
      id: this.source.id,
      createdBy: this.source.createdBy,
      createdAt: this.source.createdAt,
      updatedBy: actor,
      updatedAt: now,
    });
    return InfoSourceEntry.build(source, entries, this, now);
  }

  get id(): string {
    return this.source.id;
  }

  private static build(source: InfoSource, inputs: readonly InfoEntryInput[], previous: InfoSourceEntry | null, now: Date): InfoSourceEntry {
    if (inputs.length > INFO_ENTRIES_MAX) throw new ValidationError(`項目は${INFO_ENTRIES_MAX}件までです`, 'entries');
    const before = new Map((previous?.entries ?? []).map((e) => [e.id, e]));
    const entries = inputs.map((input, position) => {
      const f = normalizeEntryFields(input);
      assertInPeriod(f, source.period, position);
      const old = before.get(input.id);
      const unchanged = old !== undefined && old.hasSameFields(f);
      return InfoEntry.restore({
        ...f,
        id: input.id,
        sourceId: source.id,
        position,
        createdAt: old?.createdAt ?? now,
        updatedAt: unchanged ? old.updatedAt : now,
      });
    });
    return InfoSourceEntry.restore(source, entries);
  }
}
