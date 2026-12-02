import { ValidationError } from '../checklist/errors';
import { validateId } from '../checklist/validation';
import type { LocalDate } from '../shared/LocalDate';
import type { YearMonth } from './YearMonth';

export const INFO_HEADING_MAX_LENGTH = 30;
export const INFO_CONTENT_MAX_LENGTH = 300;
export const INFO_TARGETS_MAX = 10;
export const INFO_TARGET_MAX_LENGTH = 30;

const len = (s: string) => [...s].length;

/** 項目の中身（日付・見出し・対象・内容）。下書き・保存の両方で使う */
export interface InfoEntryFields {
  date: LocalDate | null;
  /** 日付のない項目を出す月。日付があれば null */
  month: YearMonth | null;
  heading: string;
  targets: readonly string[];
  content: string;
}

export interface InfoEntrySnapshot extends InfoEntryFields {
  id: string;
  sourceId: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

/** 見出し・対象・内容を検証して整える（前後空白の除去）。不正なら ValidationError */
export function normalizeEntryFields(f: InfoEntryFields): InfoEntryFields {
  if (typeof f.heading !== 'string' || typeof f.content !== 'string' || !Array.isArray(f.targets)) {
    throw new ValidationError('項目の形式が不正です', 'entry');
  }
  const heading = f.heading.trim();
  if (len(heading) > INFO_HEADING_MAX_LENGTH) {
    throw new ValidationError(`見出しは${INFO_HEADING_MAX_LENGTH}文字以内にしてください`, 'heading');
  }
  const content = f.content.trim();
  if (content.length === 0) throw new ValidationError('内容を入力してください', 'content');
  if (len(content) > INFO_CONTENT_MAX_LENGTH) {
    throw new ValidationError(`内容は${INFO_CONTENT_MAX_LENGTH}文字以内にしてください`, 'content');
  }
  const targets: string[] = [];
  for (const raw of f.targets) {
    if (typeof raw !== 'string') throw new ValidationError('対象の形式が不正です', 'targets');
    const t = raw.trim();
    if (t.length === 0 || targets.includes(t)) continue;
    if (len(t) > INFO_TARGET_MAX_LENGTH) {
      throw new ValidationError(`対象は1つ${INFO_TARGET_MAX_LENGTH}文字以内にしてください`, 'targets');
    }
    targets.push(t);
  }
  if (targets.length > INFO_TARGETS_MAX) throw new ValidationError(`対象は${INFO_TARGETS_MAX}個までにしてください`, 'targets');
  if (f.date !== null && f.month !== null) throw new ValidationError('日付と月の両方は指定できません', 'month');
  return { date: f.date, month: f.month, heading, targets: Object.freeze(targets), content };
}

/** 登録した資料の項目1件（エンティティ。design-advice.md 1.1） */
export class InfoEntry {
  readonly id: string;
  readonly sourceId: string;
  readonly position: number;
  readonly date: LocalDate | null;
  readonly month: YearMonth | null;
  readonly heading: string;
  readonly targets: readonly string[];
  readonly content: string;
  private readonly createdAtMs: number;
  private readonly updatedAtMs: number;

  private constructor(s: InfoEntrySnapshot) {
    const f = normalizeEntryFields(s);
    if (!Number.isInteger(s.position) || s.position < 0) throw new ValidationError('並び順が不正です', 'position');
    this.id = validateId(s.id);
    this.sourceId = validateId(s.sourceId);
    this.position = s.position;
    this.date = f.date;
    this.month = f.month;
    this.heading = f.heading;
    this.targets = f.targets;
    this.content = f.content;
    this.createdAtMs = time(s.createdAt, 'createdAt');
    this.updatedAtMs = time(s.updatedAt, 'updatedAt');
    Object.freeze(this);
  }

  static restore(s: InfoEntrySnapshot): InfoEntry {
    return new InfoEntry(s);
  }

  get createdAt(): Date {
    return new Date(this.createdAtMs);
  }

  get updatedAt(): Date {
    return new Date(this.updatedAtMs);
  }

  /** 中身が同じか（日付・月・見出し・対象・内容） */
  hasSameFields(f: InfoEntryFields): boolean {
    return (
      sameNullable(this.date, f.date, (a, b) => a.equals(b)) &&
      sameNullable(this.month, f.month, (a, b) => a.equals(b)) &&
      this.heading === f.heading &&
      this.content === f.content &&
      this.targets.length === f.targets.length &&
      this.targets.every((t, i) => t === f.targets[i])
    );
  }

  toSnapshot(): InfoEntrySnapshot {
    return {
      id: this.id,
      sourceId: this.sourceId,
      position: this.position,
      date: this.date,
      month: this.month,
      heading: this.heading,
      targets: [...this.targets],
      content: this.content,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

function sameNullable<T>(a: T | null, b: T | null, eq: (a: T, b: T) => boolean): boolean {
  return a === null || b === null ? a === b : eq(a, b);
}

export function time(d: Date, field: string): number {
  const t = d instanceof Date ? d.getTime() : Number.NaN;
  if (Number.isNaN(t)) throw new ValidationError('日時が不正です', field);
  return t;
}
