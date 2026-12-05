import { describe, expect, it, vi } from 'vitest';
import { OfflineError, RemoteServiceError } from '../../application/errors';
import {
  AlreadyInHouseholdError,
  HouseholdFullError,
  InvalidInviteCodeError,
  LastMemberError,
  NotHouseholdOwnerError,
  TooManyJoinAttemptsError,
} from '../../application/household/errors';
import { Checklist } from '../../domain/checklist/Checklist';
import { ValidationError } from '../../domain/checklist/errors';
import { FakeSupabaseClient as FakeClient, type FakeResponse as Response } from '../../testing/FakeSupabaseClient';
import { SupabaseHouseholdGateway, type SupabaseHouseholdClient } from './SupabaseHouseholdGateway';

const ok = (data: unknown): Response => ({ data, error: null, status: 200 });
const p0001 = (message: string): Response => ({
  data: null,
  error: { message, code: 'P0001', details: '', hint: '' },
  status: 400,
});
const offline: Response = {
  data: null,
  error: { message: 'TypeError: Load failed', code: '', details: '', hint: '' },
  status: 0,
};
const membershipJson = { household_id: 'h1', member_id: 'm1', display_name: 'パパ' };

function setup() {
  const client = new FakeClient();
  const gateway = new SupabaseHouseholdGateway(client as unknown as SupabaseHouseholdClient, { warn: vi.fn() });
  return { client, gateway };
}

describe('SupabaseHouseholdGateway', () => {
  it('getMyMembership: JSON を Membership に。所属がなければ null', async () => {
    const { client, gateway } = setup();
    client.respond('get_my_membership', ok(membershipJson), ok(null));
    const m = await gateway.getMyMembership();
    expect(m?.householdId).toBe('h1');
    expect(m?.member.id).toBe('m1');
    expect(m?.member.displayName).toBe('パパ');
    expect(await gateway.getMyMembership()).toBeNull();
  });

  it('通信できなければ OfflineError（read）', async () => {
    const { client, gateway } = setup();
    client.respond('get_my_membership', offline);
    const e = await gateway.getMyMembership().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(OfflineError);
    expect((e as OfflineError).operation).toBe('read');
  });

  it('createHousehold: 引数 p_display_name。already_in_household・invalid_display_name を変換する', async () => {
    const { client, gateway } = setup();
    client.respond('create_household', ok(membershipJson), p0001('already_in_household'), p0001('invalid_display_name'));
    expect((await gateway.createHousehold('パパ')).member.displayName).toBe('パパ');
    expect(client.calls[0]).toEqual({ fn: 'create_household', args: { p_display_name: 'パパ' } });
    await expect(gateway.createHousehold('パパ')).rejects.toBeInstanceOf(AlreadyInHouseholdError);
    await expect(gateway.createHousehold('パパ')).rejects.toBeInstanceOf(ValidationError);
  });

  it('createInvite: code と expires_at を Invite に', async () => {
    const { client, gateway } = setup();
    client.respond('create_invite', ok({ code: 'K7Q4MZ', expires_at: '2026-11-29T07:30:00.123+00:00' }));
    expect(await gateway.createInvite()).toEqual({
      code: 'K7Q4MZ',
      expiresAt: new Date('2026-11-29T07:30:00.123Z'),
    });
  });

  it('joinHousehold: status を各エラーに変える', async () => {
    const { client, gateway } = setup();
    client.respond(
      'join_household',
      ok({ status: 'joined', ...membershipJson }),
      ok({ status: 'invalid_invite' }),
      ok({ status: 'too_many_attempts' }),
      p0001('household_full'),
      p0001('already_in_household'),
    );
    expect((await gateway.joinHousehold('K7Q4MZ', 'ママ')).householdId).toBe('h1');
    expect(client.calls[0]).toEqual({ fn: 'join_household', args: { p_code: 'K7Q4MZ', p_display_name: 'ママ' } });
    await expect(gateway.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(InvalidInviteCodeError);
    await expect(gateway.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(TooManyJoinAttemptsError);
    await expect(gateway.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(HouseholdFullError);
    await expect(gateway.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(AlreadyInHouseholdError);
  });

  it('listMembers: 行を Member に。読めない行は飛ばす。is_owner の行が代表', async () => {
    const { client, gateway } = setup();
    client.respond(
      'list_household_members',
      ok([
        { member_id: 'm1', display_name: 'パパ', joined_at: '2026-11-28T00:00:00+00:00', is_owner: false },
        { member_id: 'm2', display_name: '', joined_at: '2026-11-28T00:00:00+00:00', is_owner: false },
        { member_id: 'm3', display_name: 'ママ', joined_at: '2026-11-28T00:00:00+00:00', is_owner: true },
      ]),
    );
    const list = await gateway.listMembers();
    expect(list.members.map((m) => m.displayName)).toEqual(['パパ', 'ママ']);
    expect(list.ownerId).toBe('m3');
  });

  it('listMembers: is_owner の無い古いサーバーなら代表は null', async () => {
    const { client, gateway } = setup();
    client.respond('list_household_members', ok([{ member_id: 'm1', display_name: 'パパ', joined_at: '2026-11-28T00:00:00+00:00' }]));
    expect((await gateway.listMembers()).ownerId).toBeNull();
  });

  it('updateMyDisplayName', async () => {
    const { client, gateway } = setup();
    client.respond('update_my_display_name', ok({ member_id: 'm1', display_name: 'とうちゃん' }));
    const m = await gateway.updateMyDisplayName('とうちゃん');
    expect(m.displayName).toBe('とうちゃん');
    expect(client.calls[0]?.args).toEqual({ p_display_name: 'とうちゃん' });
  });

  it('戻り値の形が違えば RemoteServiceError', async () => {
    const { client, gateway } = setup();
    client.respond('create_household', ok({ household_id: 1 }));
    await expect(gateway.createHousehold('パパ')).rejects.toBeInstanceOf(RemoteServiceError);
    client.respond('join_household', ok({ status: 'unknown' }));
    await expect(gateway.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(RemoteServiceError);
  });

  it('importChecklists: 行に変換して import_checklists を呼び、件数を返す', async () => {
    const { client, gateway } = setup();
    client.respond('get_my_membership', ok(membershipJson));
    client.respond('import_checklists', ok({ imported: 1, skipped: 0 }));
    const c = Checklist.create({ id: 'c1', name: '保育園', now: new Date('2026-11-28T00:00:00Z') }).addItem(
      { id: 'i1', name: '着替え', quantity: 3 },
      new Date('2026-11-28T00:01:00Z'),
    );
    expect(await gateway.importChecklists([c])).toEqual({ imported: 1, skipped: 0 });
    const call = client.calls.find((x) => x.fn === 'import_checklists')!;
    const rows = (call.args as { p_checklists: Array<Record<string, unknown>> }).p_checklists;
    expect(rows[0]).toMatchObject({ id: 'c1', household_id: 'h1', name: '保育園' });
    expect(rows[0]?.items).toEqual([expect.objectContaining({ id: 'i1', checklist_id: 'c1', household_id: 'h1' })]);
  });

  it('subscribeMembers: household_members の変更と、つながり直しで通知。解除でチャンネルを外す', () => {
    const { client, gateway } = setup();
    let calls = 0;
    const off = gateway.subscribeMembers('h1', () => (calls += 1));
    const channel = client.channels[0]!;
    expect(channel.topic).toMatch(/^household-members:h1:\d+$/);
    expect(channel.bindings[0]?.filter).toEqual({
      event: '*',
      schema: 'public',
      table: 'household_members',
      filter: 'household_id=eq.h1',
    });
    channel.statusCallback?.('SUBSCRIBED');
    expect(calls).toBe(0);
    channel.bindings[0]?.callback({ eventType: 'UPDATE', new: { id: 'm1' }, old: {} });
    expect(calls).toBe(1);
    channel.statusCallback?.('CHANNEL_ERROR');
    channel.statusCallback?.('SUBSCRIBED');
    expect(calls).toBe(2);
    off();
    expect(client.removed).toEqual([channel]);
    channel.bindings[0]?.callback({ eventType: 'UPDATE', new: { id: 'm1' }, old: {} });
    expect(calls).toBe(2);
  });
  it('leaveHousehold・removeMember: RPC を呼ぶ。last_member を LastMemberError に', async () => {
    const { client, gateway } = setup();
    client.respond('leave_household', ok(null), p0001('last_member'));
    await gateway.leaveHousehold();
    await expect(gateway.leaveHousehold()).rejects.toBeInstanceOf(LastMemberError);
    client.respond('remove_household_member', ok(null), p0001('cannot_remove_self'));
    await gateway.removeMember('m2');
    expect(client.calls.find((c) => c.fn === 'remove_household_member')?.args).toEqual({ p_member_id: 'm2' });
    await expect(gateway.removeMember('m1')).rejects.toBeInstanceOf(RemoteServiceError);
    client.respond('remove_household_member', p0001('not_household_owner'));
    await expect(gateway.removeMember('m2')).rejects.toBeInstanceOf(NotHouseholdOwnerError);
  });

  it('subscribeMembers: 同じ世帯を2か所で購読しても、それぞれ別のチャンネルで通知される（真っ暗になる不具合）', () => {
    const { client, gateway } = setup();
    let a = 0;
    let b = 0;
    const offA = gateway.subscribeMembers('h1', () => (a += 1));
    client.channels[0]!.statusCallback?.('SUBSCRIBED');
    gateway.subscribeMembers('h1', () => (b += 1));
    expect(client.channels).toHaveLength(2);
    client.channels[0]!.bindings[0]?.callback({ eventType: 'UPDATE', new: { id: 'm1' }, old: {} });
    client.channels[1]!.bindings[0]?.callback({ eventType: 'UPDATE', new: { id: 'm1' }, old: {} });
    expect([a, b]).toEqual([1, 1]);
    offA();
    expect(client.removed).toEqual([client.channels[0]]);
  });

  it('subscribeMembers: 削除（絞り込めない）も通知する', () => {
    const { client, gateway } = setup();
    let calls = 0;
    gateway.subscribeMembers('h1', () => (calls += 1));
    const channel = client.channels[0]!;
    const del = channel.bindings.find((b) => (b.filter as { event: string }).event === 'DELETE');
    expect(del?.filter).toEqual({ event: 'DELETE', schema: 'public', table: 'household_members' });
    del?.callback({ eventType: 'DELETE', new: {}, old: { id: 'm2' } });
    expect(calls).toBe(1);
  });
});
