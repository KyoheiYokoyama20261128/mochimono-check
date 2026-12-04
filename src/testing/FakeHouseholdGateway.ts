import type { HouseholdGateway, Invite, MemberList, Membership } from '../application/household/HouseholdGateway';
import { AlreadyInHouseholdError, InvalidInviteCodeError, LastMemberError, NotHouseholdOwnerError } from '../application/household/errors';
import type { Checklist, ChecklistId } from '../domain/checklist/Checklist';
import { Member, type HouseholdId, type MemberId } from '../domain/household/Member';

type Method =
  | 'getMyMembership'
  | 'createHousehold'
  | 'createInvite'
  | 'joinHousehold'
  | 'listMembers'
  | 'updateMyDisplayName'
  | 'leaveHousehold'
  | 'removeMember'
  | 'importChecklists';

/**
 * テスト用の HouseholdGateway。1人のユーザー（自分）から見たサーバーを Map でまねる。
 * 招待コードは addInvite で用意する（同じ世帯で発行し直すと前のコードは無効、1回限り）。
 * failNext で次の1回の呼び出しを失敗させられる。
 */
export class FakeHouseholdGateway implements HouseholdGateway {
  /** 世帯ごとの共有リスト（importChecklists で追加される） */
  readonly checklists = new Map<HouseholdId, Map<ChecklistId, Checklist>>();
  /** 各メソッドの呼び出し回数 */
  readonly calls: Record<Method, number> = {
    getMyMembership: 0,
    createHousehold: 0,
    createInvite: 0,
    joinHousehold: 0,
    listMembers: 0,
    updateMyDisplayName: 0,
    leaveHousehold: 0,
    removeMember: 0,
    importChecklists: 0,
  };
  /** 招待コードの有効期限（発行時刻からではなく固定値。テストで比べやすいように） */
  inviteExpiresAt = new Date('2026-11-29T07:30:00.000Z');

  protected membership: Membership | null = null;
  private readonly members = new Map<HouseholdId, Member[]>();
  private readonly invites = new Map<string, { householdId: HouseholdId; used: boolean }>();
  private readonly memberListeners = new Map<HouseholdId, Set<() => void>>();
  private readonly failures = new Map<Method, unknown>();
  private seq = 0;

  /** 自分がすでに世帯に入っている状態にする */
  seedMembership(displayName: string, householdId: HouseholdId = this.nextId('household')): Membership {
    const member = Member.create({ id: this.nextId('member'), displayName });
    this.addMember(householdId, member);
    this.membership = { householdId, member };
    return this.membership;
  }

  /** 別の人（パートナー）が作った世帯と、その世帯の有効な招待コードを用意する */
  seedOtherHousehold(ownerName: string, code: string): HouseholdId {
    const householdId = this.nextId('household');
    this.addMember(householdId, Member.create({ id: this.nextId('member'), displayName: ownerName }));
    this.issue(householdId, code);
    return householdId;
  }

  /** 世帯に別の人（パートナー）を加える（通知はしない。必要なら emitMembersChanged） */
  seedMember(householdId: HouseholdId, displayName: string): Member {
    const member = Member.create({ id: this.nextId('member'), displayName });
    this.addMember(householdId, member);
    return member;
  }

  /** 世帯のメンバー（自分の世帯でなくてもよい。テスト・開発用の確認） */
  membersOf(householdId: HouseholdId): Member[] {
    return [...(this.members.get(householdId) ?? [])];
  }

  /** 次の1回の呼び出しを error で失敗させる */
  failNext(method: Method, error: unknown): void {
    this.failures.set(method, error);
  }

  /** Realtime の通知をまねる（メンバーの追加・表示名の変更） */
  emitMembersChanged(householdId: HouseholdId): void {
    for (const listener of [...(this.memberListeners.get(householdId) ?? [])]) listener();
  }

  /** パートナーが自分を世帯から外した（通知も出す） */
  removeMeByPartner(): void {
    const membership = this.requireMembership();
    this.deleteMember(membership.householdId, membership.member.id);
    this.membership = null;
    this.emitMembersChanged(membership.householdId);
  }

  /** 自分の世帯の共有リスト */
  sharedChecklists(): Checklist[] {
    if (this.membership === null) return [];
    return [...(this.checklists.get(this.membership.householdId)?.values() ?? [])];
  }

  async getMyMembership(): Promise<Membership | null> {
    this.begin('getMyMembership');
    return this.membership;
  }

  async createHousehold(displayName: string): Promise<Membership> {
    this.begin('createHousehold');
    if (this.membership !== null) throw new AlreadyInHouseholdError();
    return this.seedMembership(displayName);
  }

  async createInvite(): Promise<Invite> {
    this.begin('createInvite');
    const membership = this.requireMembership();
    // 31種の文字だけで作る（テスト用の連番）
    const code = `K7Q4M${'ABCDEFGHJ'[this.seq % 9]}`;
    this.seq += 1;
    this.issue(membership.householdId, code);
    return { code, expiresAt: new Date(this.inviteExpiresAt) };
  }

  async joinHousehold(code: string, displayName: string): Promise<Membership> {
    this.begin('joinHousehold');
    const invite = this.invites.get(code);
    if (invite === undefined || invite.used) throw new InvalidInviteCodeError();
    if (this.membership !== null) {
      // 自分ひとり・リスト0件の世帯からなら移れる（9.4）
      const mine = this.members.get(this.membership.householdId) ?? [];
      if (mine.length > 1 || this.sharedChecklists().length > 0) throw new AlreadyInHouseholdError();
      this.members.delete(this.membership.householdId);
    }
    invite.used = true;
    const member = Member.create({ id: this.nextId('member'), displayName });
    this.addMember(invite.householdId, member);
    this.membership = { householdId: invite.householdId, member };
    this.emitMembersChanged(invite.householdId);
    return this.membership;
  }

  async listMembers(): Promise<MemberList> {
    this.begin('listMembers');
    const { householdId } = this.requireMembership();
    return { members: this.membersOf(householdId), ownerId: this.ownerOf(householdId) };
  }

  /** 世帯の代表（Q18）。偽物では、いちばん先に加わったメンバー（世帯を作った人。抜けたら次の人） */
  ownerOf(householdId: HouseholdId): MemberId | null {
    return this.members.get(householdId)?.[0]?.id ?? null;
  }

  async updateMyDisplayName(displayName: string): Promise<Member> {
    this.begin('updateMyDisplayName');
    const membership = this.requireMembership();
    const member = Member.create({ id: membership.member.id, displayName });
    const list = this.members.get(membership.householdId) ?? [];
    this.members.set(
      membership.householdId,
      list.map((m) => (m.id === member.id ? member : m)),
    );
    this.membership = { ...membership, member };
    this.emitMembersChanged(membership.householdId);
    return member;
  }

  async leaveHousehold(): Promise<void> {
    this.begin('leaveHousehold');
    const { householdId, member } = this.requireMembership();
    if ((this.members.get(householdId) ?? []).length <= 1) throw new LastMemberError();
    this.deleteMember(householdId, member.id);
    this.membership = null;
    this.emitMembersChanged(householdId);
  }

  async removeMember(memberId: MemberId): Promise<void> {
    this.begin('removeMember');
    const { householdId, member } = this.requireMembership();
    if (memberId === member.id) throw new Error('cannot_remove_self');
    if (this.ownerOf(householdId) !== member.id) throw new NotHouseholdOwnerError();
    this.deleteMember(householdId, memberId);
    this.emitMembersChanged(householdId);
  }

  async importChecklists(checklists: readonly Checklist[]): Promise<{ imported: number; skipped: number }> {
    this.begin('importChecklists');
    const { householdId } = this.requireMembership();
    const stored = this.checklists.get(householdId) ?? new Map<ChecklistId, Checklist>();
    this.checklists.set(householdId, stored);
    let imported = 0;
    let skipped = 0;
    for (const c of checklists) {
      if (stored.has(c.id)) {
        skipped += 1;
      } else {
        stored.set(c.id, c);
        imported += 1;
      }
    }
    return { imported, skipped };
  }

  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void {
    const set = this.memberListeners.get(householdId) ?? new Set<() => void>();
    this.memberListeners.set(householdId, set);
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  private issue(householdId: HouseholdId, code: string): void {
    // 発行すると同じ世帯の未使用コードは無効になる（最新の1つだけ有効）
    for (const invite of this.invites.values()) if (invite.householdId === householdId) invite.used = true;
    this.invites.set(code, { householdId, used: false });
  }

  private deleteMember(householdId: HouseholdId, memberId: MemberId): void {
    this.members.set(
      householdId,
      (this.members.get(householdId) ?? []).filter((m) => m.id !== memberId),
    );
  }

  private addMember(householdId: HouseholdId, member: Member): void {
    this.members.set(householdId, [...(this.members.get(householdId) ?? []), member]);
  }

  private requireMembership(): Membership {
    if (this.membership === null) throw new Error('not_in_household');
    return this.membership;
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  private begin(method: Method): void {
    this.calls[method] += 1;
    if (!this.failures.has(method)) return;
    const error = this.failures.get(method);
    this.failures.delete(method);
    throw error;
  }
}
