import { beforeEach, describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { NewerDataVersionError, type ChecklistRepository } from '../../domain/checklist/ChecklistRepository';
import { ValidationError } from '../../domain/checklist/errors';
import { InMemoryChecklistRepository } from '../../infrastructure/repository/InMemoryChecklistRepository';
import { FakeHouseholdGateway } from '../../testing/FakeHouseholdGateway';
import { FixedClock, InMemoryLocalUploadStateStore } from '../../testing/fakes';
import { OfflineError } from '../errors';
import { InvalidInviteCodeError, TooManyJoinAttemptsError } from './errors';
import { HouseholdService } from './HouseholdService';

const T0 = new Date('2026-11-28T07:00:00.000Z');
const at = (m: number) => new Date(T0.getTime() + m * 60_000);

function localList(id: string, minute: number): Checklist {
  return Checklist.create({ id, name: `リスト${id}`, now: at(minute) })
    .addItem({ id: `${id}-i1`, name: '着替え', quantity: 3 }, at(minute + 1))
    .toggleItem(`${id}-i1`, at(minute + 2));
}

/** 読むと必ず失敗するリポジトリ（新しい形式のデータなど） */
function failingRepo(error: unknown): ChecklistRepository {
  const repo = new InMemoryChecklistRepository();
  repo.findAll = () => Promise.reject(error);
  return repo;
}

describe('HouseholdService', () => {
  let gateway: FakeHouseholdGateway;
  let local: InMemoryChecklistRepository;
  let uploadState: InMemoryLocalUploadStateStore;
  let clock: FixedClock;
  let service: HouseholdService;
  /** ログインしているアカウント（null はログアウト） */
  let userId: string | null;
  const currentUser = () => userId;

  beforeEach(() => {
    gateway = new FakeHouseholdGateway();
    local = new InMemoryChecklistRepository([localList('c1', 0), localList('c2', 10)]);
    uploadState = new InMemoryLocalUploadStateStore();
    userId = 'user-1';
    clock = new FixedClock(at(60));
    service = new HouseholdService(gateway, local, uploadState, clock, currentUser);
  });

  describe('世帯の作成・参加', () => {
    it('所属がなければ getMyMembership は null', async () => {
      expect(await service.getMyMembership()).toBeNull();
    });

    it('createHousehold は表示名を正規化してから作る', async () => {
      const m = await service.createHousehold('  パパ ');
      expect(m.member.displayName).toBe('パパ');
      expect(await service.getMyMembership()).toEqual(m);
    });

    it('createHousehold は不正な表示名なら通信せずに ValidationError', async () => {
      await expect(service.createHousehold(' ')).rejects.toBeInstanceOf(ValidationError);
      await expect(service.createHousehold('あ'.repeat(11))).rejects.toThrow(
        expect.objectContaining({ field: 'displayName' }),
      );
      expect(gateway.calls.createHousehold).toBe(0);
    });

    it('joinHousehold は招待コードと表示名を正規化してから参加する', async () => {
      const householdId = gateway.seedOtherHousehold('パパ', 'K7Q4MZ');
      const m = await service.joinHousehold('k7q-4mz', ' ママ ');
      expect(m.householdId).toBe(householdId);
      expect(m.member.displayName).toBe('ママ');
      const list = await service.listMembers();
      expect(list.members.map((x) => x.displayName)).toEqual(['パパ', 'ママ']);
      expect(list.ownerId).toBe(list.members[0]?.id); // 世帯を作ったパパが代表
    });

    it('joinHousehold は形式が違えば通信せずに ValidationError', async () => {
      await expect(service.joinHousehold('K7Q4M', 'ママ')).rejects.toThrow(expect.objectContaining({ field: 'inviteCode' }));
      await expect(service.joinHousehold('K7Q4MZ', '')).rejects.toThrow(expect.objectContaining({ field: 'displayName' }));
      expect(gateway.calls.joinHousehold).toBe(0);
    });

    it('joinHousehold のゲートウェイのエラーはそのまま', async () => {
      await expect(service.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(InvalidInviteCodeError);
      gateway.failNext('joinHousehold', new TooManyJoinAttemptsError());
      await expect(service.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(TooManyJoinAttemptsError);
    });
  });

  describe('招待・メンバー', () => {
    it('issueInvite でコードを発行し、相手が参加できる', async () => {
      await service.createHousehold('パパ');
      const invite = await service.issueInvite();
      expect(invite.code).toMatch(/^[A-Z2-9]{6}$/);
      expect(invite.expiresAt).toEqual(gateway.inviteExpiresAt);
    });

    it('renameMe は表示名を正規化して変える', async () => {
      await service.createHousehold('パパ');
      const member = await service.renameMe(' とうちゃん ');
      expect(member.displayName).toBe('とうちゃん');
      expect((await service.listMembers()).members.map((m) => m.displayName)).toEqual(['とうちゃん']);
      await expect(service.renameMe('')).rejects.toBeInstanceOf(ValidationError);
      expect(gateway.calls.updateMyDisplayName).toBe(1);
    });

    it('subscribeMembers はゲートウェイの通知を中継し、解除できる', async () => {
      const { householdId } = await service.createHousehold('パパ');
      let count = 0;
      const unsubscribe = service.subscribeMembers(householdId, () => (count += 1));
      gateway.emitMembersChanged(householdId);
      unsubscribe();
      gateway.emitMembersChanged(householdId);
      expect(count).toBe(1);
    });
  });

  describe('この端末のリストを共有に移す（9.11）', () => {
    it('localUploadOffer: ローカルにリストがあり、まだなら件数', async () => {
      expect(await service.localUploadOffer()).toEqual({ checklistCount: 2 });
    });

    it('localUploadOffer: ローカルにリストがなければ null', async () => {
      const empty = new HouseholdService(gateway, new InMemoryChecklistRepository(), uploadState, clock, currentUser);
      expect(await empty.localUploadOffer()).toBeNull();
    });

    it('localUploadOffer: 移した・断ったあとは null', async () => {
      expect(await new HouseholdService(gateway, local, new InMemoryLocalUploadStateStore({ status: 'done', at: T0 }), clock, currentUser).localUploadOffer()).toBeNull();
      expect(await new HouseholdService(gateway, local, new InMemoryLocalUploadStateStore({ status: 'dismissed', at: T0 }), clock, currentUser).localUploadOffer()).toBeNull();
    });

    it('ローカルを読めなければ（新しい形式のデータなど）案内は null、件数は 0', async () => {
      const broken = new HouseholdService(gateway, failingRepo(new NewerDataVersionError(3)), uploadState, clock, currentUser);
      expect(await broken.localUploadOffer()).toBeNull();
      expect(await broken.localChecklistCount()).toBe(0);
    });

    it('localChecklistCount は移したあとも残っている件数', async () => {
      await service.createHousehold('パパ');
      await service.uploadLocalChecklists();
      expect(await service.localChecklistCount()).toBe(2);
    });

    it('uploadLocalChecklists は全リストを世帯に追加し、done を記録する。ローカルは消さない', async () => {
      await service.createHousehold('パパ');
      const before = (await local.findAll()).map((c) => c.toSnapshot());
      await expect(service.uploadLocalChecklists()).resolves.toEqual({ imported: 2, skipped: 0 });
      expect(gateway.sharedChecklists().map((c) => c.toSnapshot())).toEqual(before);
      expect(uploadState.load('user-1')).toEqual({ status: 'done', at: at(60) });
      expect((await local.findAll()).map((c) => c.toSnapshot())).toEqual(before);
      expect(await service.localUploadOffer()).toBeNull();
    });

    it('チェック状態・最終チェック日時はそのまま引き継ぐ', async () => {
      await service.createHousehold('パパ');
      await service.uploadLocalChecklists();
      const shared = gateway.sharedChecklists().find((c) => c.id === 'c1');
      expect(shared?.isItemChecked('c1-i1')).toBe(true);
      expect(shared?.lastChecked()).toEqual({ at: at(2), by: null });
    });

    it('2回移しても重複しない（同じ ID は飛ばす）', async () => {
      await service.createHousehold('パパ');
      await service.uploadLocalChecklists();
      await local.save(localList('c3', 20));
      await expect(service.uploadLocalChecklists()).resolves.toEqual({ imported: 1, skipped: 2 });
      expect(gateway.sharedChecklists()).toHaveLength(3);
    });

    it('失敗したら何も記録せずにエラーを投げる（ローカルは元のまま）', async () => {
      await service.createHousehold('パパ');
      gateway.failNext('importChecklists', new OfflineError('write'));
      await expect(service.uploadLocalChecklists()).rejects.toBeInstanceOf(OfflineError);
      expect(uploadState.saved).toEqual([]);
      expect(await service.localUploadOffer()).toEqual({ checklistCount: 2 });
      expect(await local.findAll()).toHaveLength(2);
    });

    it('ローカルを読めなければエラーを投げ、何も記録しない', async () => {
      const broken = new HouseholdService(gateway, failingRepo(new NewerDataVersionError(3)), uploadState, clock, currentUser);
      await expect(broken.uploadLocalChecklists()).rejects.toBeInstanceOf(NewerDataVersionError);
      expect(uploadState.saved).toEqual([]);
      expect(gateway.calls.importChecklists).toBe(0);
    });

    it('ローカルが0件なら通信せずに done を記録する', async () => {
      const empty = new HouseholdService(gateway, new InMemoryChecklistRepository(), uploadState, clock, currentUser);
      await expect(empty.uploadLocalChecklists()).resolves.toEqual({ imported: 0, skipped: 0 });
      expect(gateway.calls.importChecklists).toBe(0);
      expect(uploadState.load('user-1').status).toBe('done');
    });

    it('記録はアカウントごと: 別のアカウントには案内が出て、元のアカウントには出ない', async () => {
      await service.createHousehold('パパ');
      await service.uploadLocalChecklists();
      expect(uploadState.saved).toEqual([{ userId: 'user-1', state: { status: 'done', at: at(60) } }]);
      userId = 'user-2';
      expect(await service.localUploadOffer()).toEqual({ checklistCount: 2 });
      service.dismissLocalUploadOffer();
      expect(uploadState.load('user-2')).toEqual({ status: 'dismissed', at: at(60) });
      expect(await service.localUploadOffer()).toBeNull();
      userId = 'user-1';
      expect(await service.localUploadOffer()).toBeNull();
      expect(uploadState.load('user-1')).toEqual({ status: 'done', at: at(60) });
    });

    it('ログインしていなければ案内は null で、移しても何も記録しない', async () => {
      await service.createHousehold('パパ');
      userId = null;
      expect(await service.localUploadOffer()).toBeNull();
      await service.uploadLocalChecklists();
      service.dismissLocalUploadOffer();
      expect(uploadState.saved).toEqual([]);
    });

    it('dismissLocalUploadOffer は dismissed を記録し、以後は案内しない', async () => {
      service.dismissLocalUploadOffer();
      expect(uploadState.load('user-1')).toEqual({ status: 'dismissed', at: at(60) });
      expect(await service.localUploadOffer()).toBeNull();
      // 設定画面からはいつでも移せる
      expect(await service.localChecklistCount()).toBe(2);
    });
  });
});
