import type { ExtractedEntryPayload } from '../../../contract/relay';
import { ValidationError } from '../checklist/errors';
import type { LocalDate } from '../shared/LocalDate';
import {
  INFO_CONTENT_MAX_LENGTH,
  INFO_HEADING_MAX_LENGTH,
  INFO_TARGET_MAX_LENGTH,
  INFO_TARGETS_MAX,
  normalizeEntryFields,
  type InfoEntry,
  type InfoEntryFields,
} from './InfoEntry';
import { assertInPeriod, INFO_ENTRIES_MAX } from './InfoSourceEntry';
import type { YearMonth, YearMonthRange } from './YearMonth';

export const DATE_WARNING = '日付を確認してください';

/** 確認画面で直す項目の下書き */
export interface EntryDraft {
  /** 画面の中だけで使う識別子（行の key） */
  key: string;
  /** 保存済みの項目を直すときはその id。新しい行は null */
  entryId: string | null;
  date: LocalDate | null;
  month: YearMonth | null;
  heading: string;
  /** 対象（画面ではカンマ区切りで直す） */
  targets: string[];
  content: string;
  /** 「日付を確認してください」など。無ければ null */
  warning: string | null;
}

/** 1行の検証エラー（何行目か付き） */
export class EntryDraftError extends ValidationError {
  constructor(
    readonly index: number,
    message: string,
    field: string,
  ) {
    super(message, field);
  }
}

function clip(text: string, max: number): string {
  const chars = [...text.trim()];
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('');
}

/**
 * 読み取り結果（月・日だけ。年は書かせない）を下書きにする。
 * 年は資料の対象期間から決める。解決できない日付は日付なしにして警告を付ける。
 * 内容が空の行は捨て、文字数の上限で切る
 */
export function draftsFromExtracted(
  extracted: readonly ExtractedEntryPayload[],
  period: YearMonthRange,
  newKey: () => string,
): EntryDraft[] {
  const drafts: EntryDraft[] = [];
  for (const e of extracted.slice(0, INFO_ENTRIES_MAX)) {
    const content = clip(e.content, INFO_CONTENT_MAX_LENGTH);
    if (content.length === 0) continue;
    let date: LocalDate | null = null;
    let month: YearMonth | null = null;
    let warning: string | null = null;
    if (e.month !== null && e.day !== null) {
      date = period.resolveDate(e.month, e.day);
      if (date === null) warning = DATE_WARNING;
    } else if (e.month !== null) {
      month = period.yearMonths().find((ym) => ym.month === e.month) ?? null;
      if (month === null) warning = DATE_WARNING;
    }
    const targets = [...new Set(e.targets.map((t) => clip(t, INFO_TARGET_MAX_LENGTH)).filter((t) => t.length > 0))].slice(
      0,
      INFO_TARGETS_MAX,
    );
    drafts.push({
      key: newKey(),
      entryId: null,
      date,
      month,
      heading: clip(e.heading, INFO_HEADING_MAX_LENGTH),
      targets,
      content,
      warning,
    });
  }
  return drafts;
}

/** 保存済みの項目を下書きにする（「直す」） */
export function draftsFromEntries(entries: readonly InfoEntry[], newKey: () => string): EntryDraft[] {
  return entries.map((e) => ({
    key: newKey(),
    entryId: e.id,
    date: e.date,
    month: e.month,
    heading: e.heading,
    targets: [...e.targets],
    content: e.content,
    warning: null,
  }));
}

/** 空の下書き1行 */
export function blankEntryDraft(key: string, date: LocalDate | null = null): EntryDraft {
  return { key, entryId: null, date, month: null, heading: '', targets: [], content: '', warning: null };
}

/** 「さくら組, 幼児、3歳児」→ ["さくら組", "幼児", "3歳児"] */
export function parseTargets(text: string): string[] {
  return text
    .split(/[,、，]/u)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * 確認画面で直した下書きを保存できる形にする。
 * 1件以上、上限以下で、各行が正しく対象期間に入っていること。不正なら EntryDraftError（何行目か付き）
 */
export function validateDrafts(drafts: readonly EntryDraft[], period: YearMonthRange): InfoEntryFields[] {
  if (drafts.length === 0) throw new ValidationError('項目を1つ以上入力してください', 'entries');
  if (drafts.length > INFO_ENTRIES_MAX) throw new ValidationError(`項目は${INFO_ENTRIES_MAX}件までです`, 'entries');
  return drafts.map((d, i) => {
    try {
      const f = normalizeEntryFields(d);
      assertInPeriod(f, period, i);
      return f;
    } catch (e) {
      if (e instanceof ValidationError) {
        const message = e.message.startsWith(`${i + 1}行目`) ? e.message : `${i + 1}行目: ${e.message}`;
        throw new EntryDraftError(i, message, e.field);
      }
      throw e;
    }
  });
}
