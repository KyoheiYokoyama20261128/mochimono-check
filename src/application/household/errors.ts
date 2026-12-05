import { UserFacingError } from '../errors';

/** 招待コードが違う・期限切れ・使用済み（join_household の status: invalid_invite） */
export class InvalidInviteCodeError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('招待コードが違うか、有効期限が切れています', options);
  }
}

/** 招待コードの入力失敗が多すぎる（1時間に10回まで。status: too_many_attempts） */
export class TooManyJoinAttemptsError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('招待コードの入力が多すぎます。1時間ほど待ってからお試しください', options);
  }
}

/** すでに別の世帯に参加していて、その世帯にリストがあるため移れない（already_in_household） */
export class AlreadyInHouseholdError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('すでに別の世帯に参加しています。その世帯にリストがあるため移れません', options);
  }
}

/** 世帯の人数の上限（household_full） */
export class HouseholdFullError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('この世帯はこれ以上参加できません', options);
  }
}

/** バックアップのリスト・持ち物の ID が他の世帯のものと重なって復元できない（replace_all_checklists の 23505、9.4） */
export class BackupIdConflictError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('このバックアップは別の世帯で使われているため復元できませんでした', options);
  }
}

/** メンバーを外せるのは世帯の代表だけ（remove_household_member の not_household_owner。Q18） */
export class NotHouseholdOwnerError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('メンバーを外せるのは、世帯の代表（世帯を作った人）だけです', options);
  }
}

/** 世帯の最後の1人は抜けられない（leave_household の last_member。Q17） */
export class LastMemberError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('あなたが世帯の最後の1人のため、抜けられません', options);
  }
}
