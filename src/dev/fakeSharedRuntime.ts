/*
 * 開発専用: Supabase なしで共有モードの画面を試すための偽物の構成（design.md 9.14「画面の確認」）。
 * `VITE_FAKE_SHARED=1 npm run dev` のときだけ main.tsx が動的 import する（import.meta.env.DEV で囲むので
 * 本番ビルドには入らない）。データはメモリ上だけで、再読み込みすると最初からになる。
 *
 * - ログイン: どのメールアドレスでも、コード 123456 でログインできる
 * - 招待コード K7Q-4MZ: 「パパ」が作った別の世帯（リスト「保育園」入り）に参加できる
 * - オフライン: ブラウザの offline（DevTools・Playwright の setOffline）で全部の通信が失敗する
 * - window.__fakeShared: パートナーの操作をまねる（addPartner / partnerToggle / partnerReset / partnerDeleteList / partnerRemoveMe）
 */
import { StampService } from '../application/stamps/StampService';
import { SupabaseStampRepository } from '../infrastructure/supabase/SupabaseStampRepository';
import { FakeStampRemoteApi } from '../testing/FakeStampRemoteApi';
import { LocalDeviceUiStateStore } from '../infrastructure/device/LocalDeviceUiStateStore';
import { LocalPrepTimerStore } from '../infrastructure/device/LocalPrepTimerStore';
import { LocalParadeMotionPreferenceStore } from '../infrastructure/motion/LocalParadeMotionPreferenceStore';
import { LocalSkyPreferenceStore } from '../infrastructure/motion/LocalSkyPreferenceStore';
import { AuthService } from '../application/auth/AuthService';
import { BackupService } from '../application/BackupService';
import { ChecklistService } from '../application/ChecklistService';
import { FixedCurrentMemberProvider } from '../application/CurrentMemberProvider';
import { OfflineError } from '../application/errors';
import type { Membership } from '../application/household/HouseholdGateway';
import { HouseholdService } from '../application/household/HouseholdService';
import { SerialExecutor } from '../application/SerialExecutor';
import { SharedSessionController } from '../application/SharedSessionController';
import { createPushService } from '../compositionPush';
import { createLocalRepository, createSoundServices, type AppRuntime, type Services } from '../composition';
import type { Checklist } from '../domain/checklist/Checklist';
import type { HouseholdId, Member } from '../domain/household/Member';
import { BrowserBackupFileGateway } from '../infrastructure/backup/BackupFileGateway';
import { BrowserConnectionStatus } from '../infrastructure/BrowserConnectionStatus';
import { BrowserLifecycle } from '../infrastructure/BrowserLifecycle';
import { LocalUploadStateStorage } from '../infrastructure/LocalUploadStateStorage';
import { JsonBackupSerializer } from '../infrastructure/serialization/JsonBackupSerializer';
import { SupabaseBackupStore } from '../infrastructure/supabase/SupabaseBackupStore';
import { SupabaseChecklistRepository } from '../infrastructure/supabase/SupabaseChecklistRepository';
import { SupabaseRowMapper } from '../infrastructure/supabase/SupabaseRowMapper';
import { SystemClock } from '../infrastructure/SystemClock';
import { BrowserTextShareGateway } from '../infrastructure/TextShareGateway';
import { UuidGenerator } from '../infrastructure/UuidGenerator';
import { FakeAuthGateway } from '../testing/FakeAuthGateway';
import { FakeChecklistRemoteApi } from '../testing/FakeChecklistRemoteApi';
import { FakeAdviceRemoteApi } from '../testing/FakeAdviceRemoteApi';
import { FakeBackupRemoteApi } from '../testing/FakeBackupRemoteApi';
import { FakeInfoRemoteApi } from '../testing/FakeInfoRemoteApi';
import { SupabaseInfoRepository } from '../infrastructure/supabase/SupabaseInfoRepository';
import { createAdviceServices } from '../compositionAdvice';
import { SupabaseAdviceRepository, SupabaseAdviceSettingsRepository } from '../infrastructure/supabase/SupabaseAdviceRepository';
import { FakeHouseholdGateway } from '../testing/FakeHouseholdGateway';

const INVITE_CODE = 'K7Q4MZ';
const LATENCY_MS = 150;

const wait = () => new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
const isOffline = () => navigator.onLine === false;

/** 通信の遅れとオフラインをまねる（メソッドを包む） */
function withNetwork<T extends object>(target: T, reads: readonly string[]): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      const value: unknown = Reflect.get(obj, key, receiver);
      if (typeof value !== 'function' || typeof key !== 'string') return value;
      // 購読は包まない。中で private のメソッドを呼んでも包まれないように、本体に結び付ける
      if (key.startsWith('subscribe') || key === 'onStateChange') return (value as (...a: unknown[]) => unknown).bind(obj);
      if (key === 'signOut') return value;
      return async (...args: unknown[]) => {
        await wait();
        if (isOffline()) throw new OfflineError(reads.includes(key) ? 'read' : 'write');
        return (value as (...a: unknown[]) => unknown).apply(obj, args); // 中の呼び出しは包まない
      };
    },
  });
}

/** 取り込んだリストを偽のサーバー（FakeChecklistRemoteApi）にも入れる */
class DevHouseholdGateway extends FakeHouseholdGateway {
  constructor(private readonly api: FakeChecklistRemoteApi) {
    super();
  }

  override async importChecklists(checklists: readonly Checklist[]) {
    const before = new Set(this.sharedChecklists().map((c) => c.id));
    const result = await super.importChecklists(checklists);
    const householdId = this.householdId();
    for (const c of checklists) {
      if (before.has(c.id) || householdId === null) continue;
      // 本物の import_checklists と同じく、世帯の末尾に送った順で足す（5.11）
      const row = SupabaseRowMapper.toChecklistWithItemsRow(c, householdId);
      this.api.seed({ ...row, sort_order: this.api.nextSortOrder(householdId) });
      // 本物では自分の書き込みも Realtime で届く
      this.api.emitChecklistChanged(c.id);
    }
    return result;
  }

  householdId(): HouseholdId | null {
    return this.membership?.householdId ?? null;
  }

  myMemberId(): string | null {
    return this.membership?.member.id ?? null;
  }
}

export interface FakeSharedHooks {
  /** 自分の世帯にパートナーを加える */
  addPartner(displayName: string): string;
  /** パートナーが持ち物をタップした（チェック／外す） */
  partnerToggle(itemName: string): void;
  /** パートナーがリストをリセットした */
  partnerReset(listName: string): void;
  /** パートナーがリストを削除した。notify: false なら Realtime の通知を届けない（取りこぼした状態で操作すると checklist_not_found） */
  partnerDeleteList(listName: string, options?: { notify?: boolean }): void;
  /** パートナーが自分を世帯から外した（Q17） */
  partnerRemoveMe(): void;
}

declare global {
  interface Window {
    __fakeShared?: FakeSharedHooks;
  }
}

export function createFakeAppRuntime(): AppRuntime {
  const clock = new SystemClock();
  const ids = new UuidGenerator();
  const api = new FakeChecklistRemoteApi();
  const syncOffline = () => {
    api.offline = isOffline();
  };
  syncOffline();
  window.addEventListener('online', syncOffline);
  window.addEventListener('offline', syncOffline);

  const authGateway = new FakeAuthGateway();
  const householdGateway = new DevHouseholdGateway(api);
  const partners = new Map<string, Member>();

  // 招待コード K7Q-4MZ で参加できる「パパ」の世帯とリスト
  const otherId = householdGateway.seedOtherHousehold('パパ', INVITE_CODE);
  const papa = householdGateway.membersOf(otherId)[0]!;
  partners.set(otherId, papa);
  const t = (h: number, m: number) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const created = new Date(Date.now() - 3 * 86_400_000).toISOString();
  api.seed({
    id: 'dev-list-1',
    household_id: otherId,
    name: '保育園',
    last_reset_at: t(6, 50),
    last_reset_by: papa.id,
    sort_order: 1000,
    created_at: created,
    updated_at: t(7, 30),
    items: (
      [
        ['着替え', 'long-sleeve'],
        ['タオル', 'loop-towel'],
        ['水筒', 'water-bottle'],
        ['連絡帳', null],
        ['シーツ', null],
      ] as const
    ).map(([name, icon], i) => ({
      id: `dev-item-${i + 1}`,
      household_id: otherId,
      checklist_id: 'dev-list-1',
      name,
      quantity: name === '着替え' ? 3 : 1,
      sort_order: i,
      checked_at: i < 2 ? t(7, 30 - i * 5) : null,
      checked_by: i < 2 ? papa.id : null,
      icon,
      // 曜日ごとの持ち物（5.9）の見た目の確認用: シーツは月曜だけ
      weekdays: name === 'シーツ' ? [1] : null,
      only_on: null,
      skipped_at: null,
      skipped_by: null,
      created_at: created,
      updated_at: t(7, 30),
    })),
  });

  const auth = new AuthService(withNetwork(authGateway, ['restoreSession']));
  const household = new HouseholdService(
    withNetwork(householdGateway, ['getMyMembership', 'listMembers']),
    createLocalRepository({}, clock),
    new LocalUploadStateStorage(window.localStorage),
    clock,
    () => {
      const state = auth.getState();
      return state.status === 'signedIn' ? state.userId : null;
    },
  );
  const session = new SharedSessionController(auth, household);
  const connection = new BrowserConnectionStatus();
  const share = new BrowserTextShareGateway();
  const lifecycle = new BrowserLifecycle();
  const backupFiles = new BrowserBackupFileGateway();
  const sound = createSoundServices(window.localStorage);
  const parade = new LocalParadeMotionPreferenceStore(window.localStorage);
  const sky = new LocalSkyPreferenceStore(window.localStorage);
  const device = new LocalDeviceUiStateStore(window.localStorage);
  const prepTimer = new LocalPrepTimerStore(window.localStorage);

  const myHousehold = (): HouseholdId => {
    const id = householdGateway.householdId();
    if (id === null) throw new Error('まだ世帯に入っていません');
    return id;
  };
  const findItem = (itemName: string) => {
    const householdId = myHousehold();
    const item = [...api.items.values()].find((i) => i.household_id === householdId && i.name === itemName);
    if (item === undefined) throw new Error(`持ち物「${itemName}」がありません`);
    return item;
  };
  const findList = (listName: string) => {
    const householdId = myHousehold();
    const list = [...api.checklists.values()].find((c) => c.household_id === householdId && c.name === listName);
    if (list === undefined) throw new Error(`リスト「${listName}」がありません`);
    return list;
  };
  const partnerOf = (householdId: HouseholdId): Member => {
    const partner = partners.get(householdId) ?? householdGateway.membersOf(householdId).find((m) => m.id !== householdGateway.myMemberId());
    if (partner === undefined) throw new Error('パートナーがいません（addPartner を先に）');
    return partner;
  };

  window.__fakeShared = {
    addPartner(displayName) {
      const householdId = myHousehold();
      const member = householdGateway.seedMember(householdId, displayName);
      partners.set(householdId, member);
      householdGateway.emitMembersChanged(householdId);
      return member.id;
    },
    partnerToggle(itemName) {
      const item = findItem(itemName);
      const list = api.checklists.get(item.checklist_id)!;
      const now = new Date().toISOString();
      const checked = item.checked_at !== null && (list.last_reset_at === null || item.checked_at > list.last_reset_at);
      Object.assign(item, {
        checked_at: checked ? null : now,
        checked_by: checked ? null : partnerOf(item.household_id).id,
        updated_at: now,
      });
      api.emitItemChanged(item.checklist_id);
    },
    partnerReset(listName) {
      const list = findList(listName);
      const now = new Date().toISOString();
      Object.assign(list, { last_reset_at: now, last_reset_by: partnerOf(list.household_id).id, updated_at: now });
      api.emitChecklistChanged(list.id);
    },
    partnerDeleteList(listName, options) {
      const list = findList(listName);
      api.remove(list.id);
      if (options?.notify !== false) api.emitChecklistDeleted(list.id);
    },
    partnerRemoveMe() {
      householdGateway.removeMeByPartner();
    },
  };

  // アドバイス・設定の偽のサーバー（リストの有無は確かめない）
  const adviceApi = withNetwork(new FakeAdviceRemoteApi({ checkChecklists: false }), [
    'fetchAdvice',
    'fetchAdvicesByDate',
    'fetchSettings',
  ]);
  const infoApi = withNetwork(new FakeInfoRemoteApi(), ['fetchSources']);
  const stampApi = withNetwork(new FakeStampRemoteApi(), ['fetchStamps']);
  const backupApi = new FakeBackupRemoteApi(api, infoApi, adviceApi, stampApi);
  // 通知は中継サーバーが無いので使えない（設定の画面の「この端末」は「通知の準備ができていません」系の表示になる）
  const push = createPushService({
    relayUrl: undefined,
    token: async () => null,
    registry: { save: async () => {}, remove: async () => {} },
  });

  return {
    mode: 'shared',
    shared: {
      session,
      auth,
      household,
      connection,
      share,
      createHouseholdServices(m: Membership): Services {
        const repository = new SupabaseChecklistRepository(api, m.householdId, { lifecycle });
        const stampRepository = new SupabaseStampRepository(stampApi, m.householdId, { lifecycle });
        const settingsRepository = new SupabaseAdviceSettingsRepository(adviceApi, m.householdId, { lifecycle });
        const infoRepository = new SupabaseInfoRepository(infoApi, m.householdId, { lifecycle });
        const backupStore = new SupabaseBackupStore(backupApi, m.householdId, {
          checklists: repository,
          info: infoRepository,
          settings: settingsRepository,
          stamps: stampRepository,
        });
        const serial = new SerialExecutor();
        const settingsSerial = new SerialExecutor();
        const member = new FixedCurrentMemberProvider(m.member.id);
        // 本物の save_info_source と同じく、登録・更新した人は呼び出した本人（世帯に入った自分）にする
        infoApi.memberId = m.member.id;
        return {
          checklistService: new ChecklistService(repository, clock, ids, serial, member),
          backupService: new BackupService(backupStore, clock, new JsonBackupSerializer(), serial, settingsSerial),
          clock,
          backupFiles,
          sound,
          parade,
          sky,
          device,
          prepTimer,
          share,
          stamps: new StampService(stampRepository, clock),
          advice: createAdviceServices({
            repository: new SupabaseAdviceRepository(adviceApi, m.householdId, { lifecycle }),
            settingsRepository,
            settingsSerial,
            infoRepository,
            clock,
            ids,
            member,
          }),
          shared: { membership: m, household, auth, session, connection, share, push },
        };
      },
    },
  };
}
