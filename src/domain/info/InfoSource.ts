import { ValidationError } from '../checklist/errors';
import { normalizeName } from '../checklist/validation';
import type { MemberId } from '../household/Member';
import { time } from './InfoEntry';
import type { YearMonthRange } from './YearMonth';

export const INFO_TITLE_MAX_LENGTH = 40;
export const INFO_FILE_NAME_MAX_LENGTH = 200;

export type InfoMethod = 'pdf' | 'image' | 'text' | 'manual';
export const INFO_METHODS: readonly InfoMethod[] = ['pdf', 'image', 'text', 'manual'];

/** 資料の中身（題名・方法・ファイル名・対象期間）。新規・修正で利用者が決める部分 */
export interface InfoSourceFields {
  title: string;
  method: InfoMethod;
  fileName: string | null;
  period: YearMonthRange;
}

export interface InfoSourceSnapshot extends InfoSourceFields {
  id: string;
  createdBy: MemberId | null;
  updatedBy: MemberId | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 題名・ファイル名を検証して整える */
export function normalizeSourceFields(f: InfoSourceFields): InfoSourceFields {
  const title = normalizeName(f.title, '題名', INFO_TITLE_MAX_LENGTH, 'title');
  if (!INFO_METHODS.includes(f.method)) throw new ValidationError('登録の方法が不正です', 'method');
  let fileName: string | null = null;
  if (f.fileName !== null) {
    if (typeof f.fileName !== 'string') throw new ValidationError('ファイル名が不正です', 'fileName');
    const trimmed = f.fileName.trim();
    // 長いファイル名は表示用なので切る（エラーにしない）
    fileName = trimmed.length === 0 ? null : [...trimmed].slice(0, INFO_FILE_NAME_MAX_LENGTH).join('');
  }
  return { title, method: f.method, fileName, period: f.period };
}

/** 登録した資料1件（エンティティ。design-advice.md 1.1） */
export class InfoSource {
  readonly id: string;
  readonly title: string;
  readonly method: InfoMethod;
  readonly fileName: string | null;
  readonly period: YearMonthRange;
  readonly createdBy: MemberId | null;
  readonly updatedBy: MemberId | null;
  private readonly createdAtMs: number;
  private readonly updatedAtMs: number;

  private constructor(s: InfoSourceSnapshot) {
    const f = normalizeSourceFields(s);
    if (typeof s.id !== 'string' || s.id.length === 0) throw new ValidationError('ID が不正です', 'id');
    this.id = s.id;
    this.title = f.title;
    this.method = f.method;
    this.fileName = f.fileName;
    this.period = f.period;
    this.createdBy = s.createdBy;
    this.updatedBy = s.updatedBy;
    this.createdAtMs = time(s.createdAt, 'createdAt');
    this.updatedAtMs = time(s.updatedAt, 'updatedAt');
    Object.freeze(this);
  }

  static restore(s: InfoSourceSnapshot): InfoSource {
    return new InfoSource(s);
  }

  get createdAt(): Date {
    return new Date(this.createdAtMs);
  }

  get updatedAt(): Date {
    return new Date(this.updatedAtMs);
  }

  toSnapshot(): InfoSourceSnapshot {
    return {
      id: this.id,
      title: this.title,
      method: this.method,
      fileName: this.fileName,
      period: this.period,
      createdBy: this.createdBy,
      updatedBy: this.updatedBy,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
