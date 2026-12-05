import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Checklist } from '../domain/checklist/Checklist';
import { Member } from '../domain/household/Member';
import { InMemoryChecklistRepository } from '../infrastructure/repository/InMemoryChecklistRepository';
import { FakeAuthGateway } from '../testing/FakeAuthGateway';
import { FakeHouseholdGateway } from '../testing/FakeHouseholdGateway';
import { FixedClock, InMemoryLocalUploadStateStore, SequentialIdGenerator } from '../testing/fakes';
import { AuthService } from './auth/AuthService';
import { ChecklistService } from './ChecklistService';
import { FixedCurrentMemberProvider } from './CurrentMemberProvider';
import { OfflineError } from './errors';
import { InvalidInviteCodeError, LastMemberError } from './household/errors';
import { HouseholdService } from './household/HouseholdService';
import { SerialExecutor } from './SerialExecutor';
import { SharedSessionController, type SharedSessionState } from './SharedSessionController';

const T0 = new Date('2026-11-28T07:00:00.000Z');
const at = (m: number) => new Date(T0.getTime() + m * 60_000);

describe('SharedSessionController', () => {
  let authGateway: FakeAuthGateway;
  let householdGateway: FakeHouseholdGateway;
  let local: InMemoryChecklistRepository;
  let uploadState: InMemoryLocalUploadStateStore;
  let clock: FixedClock;
  let auth: AuthService;
  let household: HouseholdService;
  let controller: SharedSessionController;
  let states: SharedSessionState[];

  beforeEach(() => {
    authGateway = new FakeAuthGateway();
    householdGateway = new FakeHouseholdGateway();
    local = new InMemoryChecklistRepository();
    uploadState = new InMemoryLocalUploadStateStore();
    clock = new FixedClock(at(60));
    auth = new AuthService(authGateway);
    household = new HouseholdService(householdGateway, local, uploadState, clock, () => {
      const state = auth.getState();
      return state.status === 'signedIn' ? state.userId : null;
    });
    controller = new SharedSessionController(auth, household);
    states = [];
    controller.subscribe((s) => states.push(s));
  });

  const status = () => controller.getState().status;

  it('start 前は starting', () => {
    expect(controller.getState()).toEqual({ status: 'starting' });
  });

  it('未ログイン → signedOut（所属は読まない）', async () => {
    await controller.start();
    expect(controller.getState()).toEqual({ status: 'signedOut' });
    expect(householdGateway.calls.getMyMembership).toBe(0);
  });

  it('ログイン済み・所属なし → needsHousehold', async () => {
    authGateway.seedSession('papa@example.com');
    await controller.start();
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com' });
  });

  it('ログイン済み・所属あり → ready（justCreated: false）', async () => {
    authGateway.seedSession('papa@example.com');
    const membership = householdGateway.seedMembership('パパ');
    await controller.start();
    expect(controller.getState()).toEqual({ status: 'ready', email: 'papa@example.com', membership, justCreated: false });
    expect(householdGateway.calls.getMyMembership).toBe(1);
  });

  it('所属の取得がオフライン → error → retry で ready', async () => {
    authGateway.seedSession('papa@example.com');
    const membership = householdGateway.seedMembership('パパ');
    const offline = new OfflineError('read');
    householdGateway.failNext('getMyMembership', offline);
    await controller.start();
    expect(controller.getState()).toEqual({ status: 'error', error: offline });
    await controller.retry();
    expect(controller.getState()).toMatchObject({ status: 'ready', membership });
  });

  it('セッションの読み込みに失敗 → error → retry でやり直す', async () => {
    authGateway.seedSession('papa@example.com');
    authGateway.failNext('restoreSession', new OfflineError('read'));
    await controller.start();
    expect(status()).toBe('error');
    await controller.retry();
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com' });
  });

  it('retry は error 以外では何もしない', async () => {
    await controller.start();
    await controller.retry();
    expect(controller.getState()).toEqual({ status: 'signedOut' });
    expect(householdGateway.calls.getMyMembership).toBe(0);
  });

  it('signedOut からコードでログインすると所属を読む', async () => {
    await controller.start();
    const email = await auth.sendCode('Papa@Example.com');
    await auth.verifyCode(email, '123456');
    // 所属の読み込みは非同期なので完了を待つ
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com' });
  });

  it('作成で ready（justCreated: true）、finishLocalUpload で justCreated: false', async () => {
    authGateway.seedSession('papa@example.com');
    await controller.start();
    await controller.createHousehold(' パパ ');
    const state = controller.getState();
    expect(state).toMatchObject({ status: 'ready', email: 'papa@example.com', justCreated: true });
    if (state.status !== 'ready') throw new Error('unreachable');
    expect(state.membership.member.displayName).toBe('パパ');
    controller.finishLocalUpload();
    expect(controller.getState()).toMatchObject({ status: 'ready', justCreated: false });
  });

  it('招待コードで参加すると ready（justCreated: false）', async () => {
    const householdId = householdGateway.seedOtherHousehold('パパ', 'K7Q4MZ');
    authGateway.seedSession('mama@example.com');
    await controller.start();
    await controller.joinHousehold('k7q-4mz', 'ママ');
    expect(controller.getState()).toMatchObject({
      status: 'ready',
      email: 'mama@example.com',
      justCreated: false,
      membership: { householdId },
    });
  });

  it('作成・参加に失敗したら needsHousehold のままエラーを投げる', async () => {
    authGateway.seedSession('mama@example.com');
    await controller.start();
    await expect(controller.joinHousehold('K7Q4MZ', 'ママ')).rejects.toBeInstanceOf(InvalidInviteCodeError);
    householdGateway.failNext('createHousehold', new OfflineError('write'));
    await expect(controller.createHousehold('ママ')).rejects.toBeInstanceOf(OfflineError);
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'mama@example.com' });
  });

  it('needsHousehold 以外で作成・参加しようとするとエラー（通信しない）', async () => {
    await controller.start();
    await expect(controller.createHousehold('パパ')).rejects.toThrow(Error);
    await expect(controller.joinHousehold('K7Q4MZ', 'パパ')).rejects.toThrow(Error);
    expect(householdGateway.calls.createHousehold).toBe(0);
    expect(householdGateway.calls.joinHousehold).toBe(0);
  });

  it('ログアウトで signedOut', async () => {
    authGateway.seedSession('papa@example.com');
    householdGateway.seedMembership('パパ');
    await controller.start();
    await auth.signOut();
    expect(controller.getState()).toEqual({ status: 'signedOut' });
  });

  it('トークン更新の失敗で、どの状態からでも signedOut', async () => {
    authGateway.seedSession('papa@example.com');
    await controller.start();
    expect(status()).toBe('needsHousehold');
    authGateway.expireSession();
    expect(controller.getState()).toEqual({ status: 'signedOut' });
  });

  it('トークン更新（同じユーザーの signedIn）では所属を読み直さない', async () => {
    authGateway.seedSession('papa@example.com');
    householdGateway.seedMembership('パパ');
    await controller.start();
    authGateway.refreshToken();
    expect(householdGateway.calls.getMyMembership).toBe(1);
    expect(status()).toBe('ready');
  });

  it('所属の読み込み中にログアウトしたら、読み込み結果で上書きしない', async () => {
    authGateway.seedSession('papa@example.com');
    householdGateway.seedMembership('パパ');
    const started = controller.start();
    authGateway.expireSession();
    await started;
    expect(controller.getState()).toEqual({ status: 'signedOut' });
  });

  it('ログアウト後に再ログインすると所属を読み直す', async () => {
    authGateway.seedSession('papa@example.com');
    householdGateway.seedMembership('パパ');
    await controller.start();
    await auth.signOut();
    await auth.sendCode('papa@example.com');
    await auth.verifyCode('papa@example.com', '123456');
    await new Promise((r) => setTimeout(r, 0));
    expect(status()).toBe('ready');
    expect(householdGateway.calls.getMyMembership).toBe(2);
  });

  it('updateMembership で表示名を差し替える。別のメンバーなら無視', async () => {
    authGateway.seedSession('papa@example.com');
    householdGateway.seedMembership('パパ');
    await controller.start();
    const renamed = await household.renameMe('とうちゃん');
    controller.updateMembership(renamed);
    expect(controller.getState()).toMatchObject({ status: 'ready', membership: { member: { displayName: 'とうちゃん' } } });
    controller.updateMembership(Member.create({ id: 'someone-else', displayName: '別人' }));
    expect(controller.getState()).toMatchObject({ membership: { member: { displayName: 'とうちゃん' } } });
  });

  it('ready 以外では updateMembership・finishLocalUpload は何もしない', async () => {
    authGateway.seedSession('papa@example.com');
    await controller.start();
    controller.updateMembership(Member.create({ id: 'm1', displayName: 'パパ' }));
    controller.finishLocalUpload();
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com' });
  });

  it('購読を解除すると通知されない', async () => {
    const seen: SharedSessionState[] = [];
    controller.subscribe((s) => seen.push(s))();
    await controller.start();
    expect(seen).toEqual([]);
    expect(states.at(-1)).toEqual({ status: 'signedOut' });
  });

  it('通しの流れ: ログイン → 世帯を作る → この端末のリストを共有に移す → 共有リストを自分の名前でチェック', async () => {
    // 第1段階で使っていたローカルのリスト（誰がは記録なし）
    const phase1 = Checklist.create({ id: 'local-1', name: '保育園', now: at(0) })
      .addItem({ id: 'i1', name: '着替え', quantity: 3 }, at(1))
      .addItem({ id: 'i2', name: '連絡帳' }, at(2))
      .toggleItem('i1', at(3));
    await local.save(phase1);

    // 起動 → 未ログイン
    await controller.start();
    expect(status()).toBe('signedOut');

    // A1 → A2: コードを送って確かめる
    const email = await auth.sendCode(' papa@example.com ');
    expect(authGateway.sentCodes).toEqual(['papa@example.com']);
    await auth.verifyCode(email, '123 456');
    await new Promise((r) => setTimeout(r, 0));
    expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com' });

    // H2: 世帯を作る → M1 を出す
    await controller.createHousehold('パパ');
    const ready = controller.getState();
    if (ready.status !== 'ready') throw new Error(`ready ではない: ${ready.status}`);
    expect(ready.justCreated).toBe(true);
    expect(await household.localUploadOffer()).toEqual({ checklistCount: 1 });

    // M1: 「移す」
    await expect(household.uploadLocalChecklists()).resolves.toEqual({ imported: 1, skipped: 0 });
    controller.finishLocalUpload();
    expect(controller.getState()).toMatchObject({ status: 'ready', justCreated: false });
    expect(await household.localUploadOffer()).toBeNull();
    // ローカルは消えていない
    expect((await local.findAll()).map((c) => c.id)).toEqual(['local-1']);

    // 共有されたリスト（チェック状態はそのまま、誰がは null）
    const [shared] = householdGateway.sharedChecklists();
    expect(shared?.toSnapshot()).toEqual(phase1.toSnapshot());
    expect(shared?.checkOf('i1')).toEqual({ at: at(3), by: null });

    // 世帯用の ChecklistService（composition の createHouseholdServices と同じ組み立て）で自分の名前でチェックする
    const sharedRepo = new InMemoryChecklistRepository(householdGateway.sharedChecklists());
    const service = new ChecklistService(
      sharedRepo,
      clock,
      new SequentialIdGenerator(),
      new SerialExecutor(),
      new FixedCurrentMemberProvider(ready.membership.member.id),
    );
    const checked = await service.toggleItem('local-1', 'i2');
    expect(checked.checkOf('i2')).toEqual({ at: at(60), by: ready.membership.member.id });
    expect(checked.lastChecked()?.by).toBe(ready.membership.member.id);

    // 招待コードを発行してパートナーに渡せる
    const invite = await household.issueInvite();
    expect(invite.code).toHaveLength(6);
  });

  describe('世帯から抜ける・外される（Q17）', () => {
    const readyWithPartner = async () => {
      authGateway.seedSession('papa@example.com');
      const membership = householdGateway.seedMembership('パパ');
      const partner = householdGateway.seedMember(membership.householdId, 'ママ');
      await controller.start();
      expect(status()).toBe('ready');
      return { membership, partner };
    };

    it('抜けると needsHousehold（notice: left）。世帯にはパートナーだけが残る', async () => {
      const { membership, partner } = await readyWithPartner();
      await controller.leaveHousehold();
      expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com', notice: 'left' });
      expect(householdGateway.membersOf(membership.householdId).map((m) => m.id)).toEqual([partner.id]);
    });

    it('最後の1人は抜けられない（状態は変わらない）', async () => {
      authGateway.seedSession('papa@example.com');
      householdGateway.seedMembership('パパ');
      await controller.start();
      await expect(controller.leaveHousehold()).rejects.toBeInstanceOf(LastMemberError);
      expect(status()).toBe('ready');
    });

    it('パートナーに外されたら、通知で needsHousehold（notice: removed）', async () => {
      await readyWithPartner();
      householdGateway.removeMeByPartner();
      await vi.waitFor(() => expect(status()).toBe('needsHousehold'));
      expect(controller.getState()).toEqual({ status: 'needsHousehold', email: 'papa@example.com', notice: 'removed' });
    });

    it('ほかのメンバーの変更の通知では ready のまま。所属を読めなくても変えない', async () => {
      const { membership, partner } = await readyWithPartner();
      await household.removeMember(partner.id);
      await vi.waitFor(() => expect(householdGateway.calls.getMyMembership).toBeGreaterThan(1));
      expect(status()).toBe('ready');
      householdGateway.failNext('getMyMembership', new OfflineError('read'));
      householdGateway.emitMembersChanged(membership.householdId);
      await controller.recheckMembership();
      expect(status()).toBe('ready');
    });

    it('世帯を抜けたら、その世帯の通知は見ない', async () => {
      const { membership } = await readyWithPartner();
      await controller.leaveHousehold();
      const calls = householdGateway.calls.getMyMembership;
      householdGateway.emitMembersChanged(membership.householdId);
      expect(householdGateway.calls.getMyMembership).toBe(calls);
    });
  });
});
