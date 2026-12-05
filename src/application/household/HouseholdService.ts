import type { ChecklistRepository } from '../../domain/checklist/ChecklistRepository';
import { parseInviteCode } from '../../domain/household/InviteCode';
import { normalizeDisplayName, type HouseholdId, type Member, type MemberId } from '../../domain/household/Member';
import type { Clock } from '../../domain/shared/Clock';
import type { HouseholdGateway, Invite, MemberList, Membership } from './HouseholdGateway';
import type { LocalUploadStateStore } from './LocalUploadStateStore';

/**
 * 世帯のユースケース（design.md 9.8・9.11）。入力の正規化と、ローカルのリストを共有に移す段取りを行う。
 * 入力が不正なら ValidationError（通信しない）。通信・世帯のエラーはゲートウェイのものをそのまま投げる。
 */
export class HouseholdService {
  constructor(
    private readonly gateway: HouseholdGateway,
    /** この端末の LocalStorageChecklistRepository（読むだけ。書き換えない・消さない） */
    private readonly localChecklists: ChecklistRepository,
    private readonly uploadState: LocalUploadStateStore,
    private readonly clock: Clock,
    /** ログインしているアカウントのユーザー ID（LocalUploadState はアカウントごと）。ログインしていなければ null */
    private readonly currentUserId: () => string | null,
  ) {}

  getMyMembership(): Promise<Membership | null> {
    return this.gateway.getMyMembership();
  }

  /** normalizeDisplayName してから世帯を作る */
  async createHousehold(displayName: string): Promise<Membership> {
    return this.gateway.createHousehold(normalizeDisplayName(displayName));
  }

  /** parseInviteCode・normalizeDisplayName してから参加する */
  async joinHousehold(code: string, displayName: string): Promise<Membership> {
    const normalizedCode = parseInviteCode(code);
    const normalizedName = normalizeDisplayName(displayName);
    return this.gateway.joinHousehold(normalizedCode, normalizedName);
  }

  /** 招待コードを発行する（前のコードは無効になる） */
  issueInvite(): Promise<Invite> {
    return this.gateway.createInvite();
  }

  /** メンバー一覧と代表（Q18） */
  listMembers(): Promise<MemberList> {
    return this.gateway.listMembers();
  }

  /** normalizeDisplayName してから自分の表示名を変える */
  async renameMe(displayName: string): Promise<Member> {
    return this.gateway.updateMyDisplayName(normalizeDisplayName(displayName));
  }

  /** 自分が世帯から抜ける（Q17）。最後の1人なら LastMemberError */
  leaveHousehold(): Promise<void> {
    return this.gateway.leaveHousehold();
  }

  /** 同じ世帯の別のメンバーを外す（Q17）。代表でなければ NotHouseholdOwnerError（Q18） */
  removeMember(memberId: MemberId): Promise<void> {
    return this.gateway.removeMember(memberId);
  }

  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void {
    return this.gateway.subscribeMembers(householdId, listener);
  }

  /** 世帯を作った直後に自動で「移しますか？」を出すか。ローカルにリストがあり、まだ移していない・断っていなければ件数 */
  async localUploadOffer(): Promise<{ checklistCount: number } | null> {
    const userId = this.currentUserId();
    if (userId === null || this.uploadState.load(userId).status !== 'none') return null;
    const checklistCount = await this.localChecklistCount();
    return checklistCount > 0 ? { checklistCount } : null;
  }

  /** 設定画面用。ローカルに残っているリストの件数（0 なら項目を出さない）。読めなければ（新しい形式のデータなど）0 */
  async localChecklistCount(): Promise<number> {
    try {
      return (await this.localChecklists.findAll()).length;
    } catch {
      return 0;
    }
  }

  /**
   * ローカルの全リストを世帯に追加する（同じ ID のリストは飛ばす）。成功したら、ログインしているアカウントに 'done' を記録する。
   * ローカルのデータは消さない。失敗したら何も記録せずにエラーを投げる
   */
  async uploadLocalChecklists(): Promise<{ imported: number; skipped: number }> {
    const checklists = await this.localChecklists.findAll();
    const result = checklists.length === 0 ? { imported: 0, skipped: 0 } : await this.gateway.importChecklists(checklists);
    this.record('done');
    return result;
  }

  /** 「移さない」を記録（自動の案内を二度と出さない。設定画面からはいつでも移せる） */
  dismissLocalUploadOffer(): void {
    this.record('dismissed');
  }

  private record(status: 'done' | 'dismissed'): void {
    const userId = this.currentUserId();
    if (userId !== null) this.uploadState.save(userId, { status, at: this.clock.now() });
  }
}
