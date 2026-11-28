import type { MemberId } from '../domain/household/Member';

/** 今操作している人（チェック・リセットした人として記録する。design.md 5.4・9.8） */
export interface CurrentMemberProvider {
  /** 今操作している人。ローカルモードでは null */
  currentMemberId(): MemberId | null;
}

/** ローカルモード用: 常に null（誰がを記録しない。第1段階と同じ動き） */
export const NO_CURRENT_MEMBER: CurrentMemberProvider = Object.freeze({
  currentMemberId: () => null,
});

/** 共有モード用: 所属が決まった世帯での自分のメンバー ID を返す */
export class FixedCurrentMemberProvider implements CurrentMemberProvider {
  constructor(private readonly memberId: MemberId) {}

  currentMemberId(): MemberId {
    return this.memberId;
  }
}
