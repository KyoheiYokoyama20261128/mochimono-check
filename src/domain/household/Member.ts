import { normalizeName, validateId } from '../checklist/validation';

/** 世帯の ID（households.id） */
export type HouseholdId = string;
/** 世帯のメンバーの ID（household_members.id）。チェック・リセットした人として記録する */
export type MemberId = string;

/** 表示名の最大文字数（コードポイント単位） */
export const DISPLAY_NAME_MAX_LENGTH = 10;

const DISPLAY_NAME_LABEL = '表示名';

/** 前後の空白を除いた表示名。1〜10文字でなければ ValidationError（field: 'displayName'） */
export function normalizeDisplayName(name: unknown): string {
  return normalizeName(name, DISPLAY_NAME_LABEL, DISPLAY_NAME_MAX_LENGTH, 'displayName');
}

/** 世帯のメンバー（値オブジェクト） */
export class Member {
  private constructor(
    readonly id: MemberId,
    readonly displayName: string,
  ) {
    Object.freeze(this);
  }

  /** ID と表示名を検証して作る */
  static create(params: { id: MemberId; displayName: string }): Member {
    return new Member(validateId(params.id), normalizeDisplayName(params.displayName));
  }

  equals(other: Member): boolean {
    return this.id === other.id && this.displayName === other.displayName;
  }
}
