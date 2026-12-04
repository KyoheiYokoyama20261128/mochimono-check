import type { Checklist } from '../../domain/checklist/Checklist';
import type { HouseholdId, Member, MemberId } from '../../domain/household/Member';

/** 自分の所属（どの世帯の、どのメンバーか） */
export interface Membership {
  householdId: HouseholdId;
  member: Member;
}

/**
 * 世帯のメンバー一覧と代表（Q18）。代表 = 世帯を作った人。その人がもう世帯にいなければ、いちばん先に入った人。
 * ほかのメンバーを外せるのは代表だけ。ownerId は分からなければ（代表の列が無い古いサーバー）null
 */
export interface MemberList {
  members: Member[];
  ownerId: MemberId | null;
}

/** 発行した招待コード。code は正規化済みの6文字（表示は formatInviteCode） */
export interface Invite {
  code: string;
  expiresAt: Date;
}

/**
 * 世帯の管理（Supabase の RPC・Realtime）の窓口。実装は infrastructure/supabase/SupabaseHouseholdGateway。
 * 引数は HouseholdService が正規化してから渡す。
 * 通信できなければ OfflineError、想定外のエラーは RemoteServiceError（application/errors.ts）。
 */
export interface HouseholdGateway {
  /** 自分の所属。どの世帯にも入っていなければ null（RPC get_my_membership） */
  getMyMembership(): Promise<Membership | null>;
  /** 世帯を作り、自分をメンバーにする（RPC create_household）。すでに所属があれば AlreadyInHouseholdError */
  createHousehold(displayName: string): Promise<Membership>;
  /** 招待コードを発行する。同じ世帯の未使用のコードは無効になる（RPC create_invite） */
  createInvite(): Promise<Invite>;
  /**
   * 招待コードで世帯に参加する（RPC join_household）。
   * InvalidInviteCodeError / TooManyJoinAttemptsError / AlreadyInHouseholdError / HouseholdFullError
   */
  joinHousehold(code: string, displayName: string): Promise<Membership>;
  /** 世帯のメンバー一覧と代表（RPC list_household_members） */
  listMembers(): Promise<MemberList>;
  /** 自分の表示名を変える（RPC update_my_display_name） */
  updateMyDisplayName(displayName: string): Promise<Member>;
  /**
   * 自分が世帯から抜ける（RPC leave_household。Q17）。自分の記録は「不明」になり、世帯のリストは残る。
   * 世帯の最後の1人なら LastMemberError
   */
  leaveHousehold(): Promise<void>;
  /**
   * 同じ世帯の別のメンバーを外す（RPC remove_household_member。Q17）。もう外れていれば何もしない。
   * 自分が代表でなければ NotHouseholdOwnerError（Q18）
   */
  removeMember(memberId: MemberId): Promise<void>;
  /** リストを世帯に追加する。同じ ID のリストがすでにあれば飛ばす（RPC import_checklists） */
  importChecklists(checklists: readonly Checklist[]): Promise<{ imported: number; skipped: number }>;
  /**
   * メンバーの追加・表示名の変更・抜けた・外されたを通知する（Realtime household_members）。戻り値は購読解除関数。
   * 抜けた・外されたの通知（DELETE）は世帯で絞れないので、他の世帯の変更でも呼ばれることがある
   */
  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void;
}
