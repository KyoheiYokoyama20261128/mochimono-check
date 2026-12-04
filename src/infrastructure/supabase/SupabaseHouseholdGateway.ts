import type { SupabaseClient } from '@supabase/supabase-js';
import { RemoteServiceError } from '../../application/errors';
import type { HouseholdGateway, Invite, MemberList, Membership } from '../../application/household/HouseholdGateway';
import { InvalidInviteCodeError, TooManyJoinAttemptsError } from '../../application/household/errors';
import type { Checklist } from '../../domain/checklist/Checklist';
import { parseInviteCode } from '../../domain/household/InviteCode';
import { Member, type HouseholdId, type MemberId } from '../../domain/household/Member';
import { toAppError } from './errors';
import { subscribePostgresChanges } from './realtime';
import { request } from './request';
import { SupabaseRowMapper } from './SupabaseRowMapper';

export type SupabaseHouseholdClient = Pick<SupabaseClient, 'rpc' | 'channel' | 'removeChannel'>;

/** 戻り値の形が想定と違う（サーバーとアプリの版の食い違いなど） */
class UnexpectedResponseError extends Error {
  constructor(fn: string, cause?: unknown) {
    super(`${fn} の戻り値の形式が不正です`, { cause });
    this.name = 'UnexpectedResponseError';
  }
}

function record(value: unknown, fn: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new UnexpectedResponseError(fn);
  return value as Record<string, unknown>;
}

function str(obj: Record<string, unknown>, key: string, fn: string): string {
  const v = obj[key];
  if (typeof v !== 'string') throw new UnexpectedResponseError(fn);
  return v;
}

function memberOf(obj: Record<string, unknown>, fn: string): Member {
  try {
    return Member.create({ id: str(obj, 'member_id', fn), displayName: str(obj, 'display_name', fn) });
  } catch (e) {
    throw e instanceof UnexpectedResponseError ? e : new UnexpectedResponseError(fn, e);
  }
}

function parseMembership(value: unknown, fn: string): Membership {
  const obj = record(value, fn);
  return { householdId: str(obj, 'household_id', fn), member: memberOf(obj, fn) };
}

/**
 * 世帯の管理（RPC・Realtime household_members。design.md 9.4・9.9）。
 * RPC の戻り値（スネークケースの JSON）を Membership / Member / Invite に変える。
 * 通信できなければ OfflineError、業務エラーは各エラー（errors.ts の toAppError）、形式違いは RemoteServiceError。
 */
export class SupabaseHouseholdGateway implements HouseholdGateway {
  /** 最後に分かった自分の世帯（取り込みの行に入れる） */
  private knownHouseholdId: HouseholdId | null = null;

  constructor(
    private readonly client: SupabaseHouseholdClient,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  getMyMembership(): Promise<Membership | null> {
    return this.rpc('get_my_membership', {}, 'read', (data) =>
      data === null ? null : this.membershipOf(data, 'get_my_membership'),
    );
  }

  createHousehold(displayName: string): Promise<Membership> {
    return this.rpc('create_household', { p_display_name: displayName }, 'write', (data) =>
      this.membershipOf(data, 'create_household'),
    );
  }

  createInvite(): Promise<Invite> {
    return this.rpc('create_invite', {}, 'write', (data): Invite => {
      const obj = record(data, 'create_invite');
      const expiresAt = new Date(str(obj, 'expires_at', 'create_invite'));
      if (Number.isNaN(expiresAt.getTime())) throw new UnexpectedResponseError('create_invite');
      let code: string;
      try {
        code = parseInviteCode(str(obj, 'code', 'create_invite'));
      } catch (e) {
        throw new UnexpectedResponseError('create_invite', e);
      }
      return { code, expiresAt };
    });
  }

  joinHousehold(code: string, displayName: string): Promise<Membership> {
    return this.rpc('join_household', { p_code: code, p_display_name: displayName }, 'write', (data) => {
      const obj = record(data, 'join_household');
      switch (obj.status) {
        case 'joined':
          return this.membershipOf(obj, 'join_household');
        case 'invalid_invite':
          throw new InvalidInviteCodeError();
        case 'too_many_attempts':
          throw new TooManyJoinAttemptsError();
        default:
          throw new UnexpectedResponseError('join_household');
      }
    });
  }

  listMembers(): Promise<MemberList> {
    return this.rpc('list_household_members', {}, 'read', (data) => {
      if (!Array.isArray(data)) throw new UnexpectedResponseError('list_household_members');
      const members: Member[] = [];
      let ownerId: MemberId | null = null;
      for (const row of data) {
        try {
          const obj = record(row, 'list_household_members');
          const member = memberOf(obj, 'list_household_members');
          members.push(member);
          // is_owner の無い古いサーバー（20261207001400 の適用前）なら代表は分からない（null）
          if (obj.is_owner === true) ownerId = member.id;
        } catch (e) {
          this.logger.warn('[mochimono-check] 読めないメンバーを読み飛ばしました', e);
        }
      }
      return { members, ownerId };
    });
  }

  updateMyDisplayName(displayName: string): Promise<Member> {
    return this.rpc('update_my_display_name', { p_display_name: displayName }, 'write', (data) =>
      memberOf(record(data, 'update_my_display_name'), 'update_my_display_name'),
    );
  }

  leaveHousehold(): Promise<void> {
    return this.rpc('leave_household', {}, 'write', () => undefined);
  }

  removeMember(memberId: MemberId): Promise<void> {
    return this.rpc('remove_household_member', { p_member_id: memberId }, 'write', () => undefined);
  }

  async importChecklists(checklists: readonly Checklist[]): Promise<{ imported: number; skipped: number }> {
    // household_id はサーバーが自分の世帯で上書きするが、uuid として読める値が要る（jsonb_populate_recordset）
    const householdId = this.knownHouseholdId ?? (await this.getMyMembership())?.householdId;
    if (householdId === undefined) throw new RemoteServiceError({ cause: new Error('not_in_household') });
    const rows = checklists.map((c) => SupabaseRowMapper.toChecklistWithItemsRow(c, householdId));
    return this.rpc('import_checklists', { p_checklists: rows }, 'write', (data) => {
      const obj = record(data, 'import_checklists');
      const { imported, skipped } = obj;
      if (typeof imported !== 'number' || typeof skipped !== 'number') {
        throw new UnexpectedResponseError('import_checklists');
      }
      return { imported, skipped };
    });
  }

  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void {
    let disconnected = false;
    return subscribePostgresChanges(
      this.client,
      `household-members:${householdId}`,
      [
        { event: '*', table: 'household_members', filter: `household_id=eq.${householdId}`, onChange: () => listener() },
        // DELETE（抜けた・外された）はフィルタできず、フィルタ付きの登録には届かない。どの世帯の削除でも読み直してもらう（Q17）
        { event: 'DELETE', table: 'household_members', onChange: () => listener() },
      ],
      (status) => {
        if (status === 'disconnected') disconnected = true;
        else if (disconnected) {
          // 切れている間の変更は失われているので読み直してもらう
          disconnected = false;
          listener();
        }
      },
    );
  }

  private membershipOf(value: unknown, fn: string): Membership {
    const membership = parseMembership(value, fn);
    this.knownHouseholdId = membership.householdId;
    return membership;
  }

  private async rpc<T>(
    fn: string,
    args: Record<string, unknown>,
    operation: 'read' | 'write',
    parse: (data: unknown) => T,
  ): Promise<T> {
    let data: unknown;
    try {
      data = await request(() => this.client.rpc(fn, args));
    } catch (e) {
      throw toAppError(e, operation);
    }
    try {
      return parse(data);
    } catch (e) {
      if (e instanceof UnexpectedResponseError) throw new RemoteServiceError({ cause: e });
      throw e;
    }
  }
}
