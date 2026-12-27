import { AuthService } from './application/auth/AuthService';
import { StampService } from './application/stamps/StampService';
import { SupabaseStampRemoteApi } from './infrastructure/supabase/StampRemoteApi';
import { SupabaseStampRepository } from './infrastructure/supabase/SupabaseStampRepository';
import { LocalDeviceUiStateStore } from './infrastructure/device/LocalDeviceUiStateStore';
import { LocalPrepTimerStore } from './infrastructure/device/LocalPrepTimerStore';
import { LocalParadeMotionPreferenceStore } from './infrastructure/motion/LocalParadeMotionPreferenceStore';
import { LocalSkyPreferenceStore } from './infrastructure/motion/LocalSkyPreferenceStore';
import { BackupService } from './application/BackupService';
import { ChecklistService } from './application/ChecklistService';
import { FixedCurrentMemberProvider } from './application/CurrentMemberProvider';
import type { Membership } from './application/household/HouseholdGateway';
import { HouseholdService } from './application/household/HouseholdService';
import { SerialExecutor } from './application/SerialExecutor';
import { SharedSessionController } from './application/SharedSessionController';
import {
  browserLocalStorage,
  createLocalRepository,
  createSoundServices,
  type CreateAppRuntimeOptions,
  type Services,
  type SharedRuntime,
} from './composition';
import { BrowserBackupFileGateway } from './infrastructure/backup/BackupFileGateway';
import { BrowserConnectionStatus } from './infrastructure/BrowserConnectionStatus';
import { BrowserLifecycle } from './infrastructure/BrowserLifecycle';
import { LocalUploadStateStorage } from './infrastructure/LocalUploadStateStorage';
import { JsonBackupSerializer } from './infrastructure/serialization/JsonBackupSerializer';
import { SupabaseBackupRemoteApi } from './infrastructure/supabase/BackupRemoteApi';
import { SupabaseBackupStore } from './infrastructure/supabase/SupabaseBackupStore';
import type { SupabaseConfig } from './infrastructure/supabase/config';
import { SupabaseAuthGateway } from './infrastructure/supabase/SupabaseAuthGateway';
import { SupabaseChecklistRemoteApi } from './infrastructure/supabase/SupabaseChecklistRemoteApi';
import { SupabaseChecklistRepository } from './infrastructure/supabase/SupabaseChecklistRepository';
import { createSupabaseClient } from './infrastructure/supabase/supabaseClient';
import { SupabaseHouseholdGateway } from './infrastructure/supabase/SupabaseHouseholdGateway';
import { SupabaseAdviceRemoteApi } from './infrastructure/supabase/AdviceRemoteApi';
import { SupabaseAdviceRepository, SupabaseAdviceSettingsRepository } from './infrastructure/supabase/SupabaseAdviceRepository';
import { SupabaseInfoRemoteApi } from './infrastructure/supabase/InfoRemoteApi';
import { SupabaseInfoRepository } from './infrastructure/supabase/SupabaseInfoRepository';
import { createAdviceServices } from './compositionAdvice';
import { createPushService } from './compositionPush';
import { SupabasePushSubscriptionRegistry } from './infrastructure/supabase/SupabasePushSubscriptionRegistry';
import { SystemClock } from './infrastructure/SystemClock';
import { BrowserTextShareGateway } from './infrastructure/TextShareGateway';
import { UuidGenerator } from './infrastructure/UuidGenerator';

/** ログインしているアカウントのユーザー ID（「共有に移す」の記録をアカウントごとにするため。9.9） */
function signedInUserId(auth: AuthService): string | null {
  const state = auth.getState();
  return state.status === 'signedIn' ? state.userId : null;
}

/**
 * 共有モードの組み立て（design.md 9.10）。composition.ts の createAppRuntime から動的 import で読む
 * （supabase-js をローカルモードのチャンクに入れないため）。ここでは通信しない（Supabase クライアントを作るだけ）。
 */
export function createSharedRuntime(options: CreateAppRuntimeOptions & { supabase: SupabaseConfig }): SharedRuntime {
  const clock = options.clock ?? new SystemClock();
  const ids = options.ids ?? new UuidGenerator();
  const client = createSupabaseClient(options.supabase);
  const api = new SupabaseChecklistRemoteApi(client);
  const adviceApi = new SupabaseAdviceRemoteApi(client);
  const infoApi = new SupabaseInfoRemoteApi(client);
  const stampApi = new SupabaseStampRemoteApi(client);
  const backupApi = new SupabaseBackupRemoteApi(client);
  const auth = new AuthService(new SupabaseAuthGateway(client.auth));
  const household = new HouseholdService(
    new SupabaseHouseholdGateway(client),
    // この端末の第1段階のリスト（読むだけ。書き換えない・消さない。9.11）
    createLocalRepository(options, clock),
    options.uploadState ?? new LocalUploadStateStorage(options.storage ?? window.localStorage),
    clock,
    () => signedInUserId(auth),
  );
  const session = new SharedSessionController(auth, household);
  const connection = options.connection ?? new BrowserConnectionStatus();
  const share = options.share ?? new BrowserTextShareGateway();
  const lifecycle = options.lifecycle ?? new BrowserLifecycle();
  const backupFiles = options.backupFiles ?? new BrowserBackupFileGateway();
  const sound = options.sound ?? createSoundServices(options.storage ?? browserLocalStorage());
  const parade = new LocalParadeMotionPreferenceStore(options.storage ?? browserLocalStorage());
  const sky = new LocalSkyPreferenceStore(options.storage ?? browserLocalStorage());
  const device = new LocalDeviceUiStateStore(options.storage ?? browserLocalStorage());
  const prepTimer = new LocalPrepTimerStore(options.storage ?? browserLocalStorage());
  // 通知（design.md 5.17）。受け取るかは端末ごと、送るのは中継サーバー
  const push = createPushService({
    relayUrl: import.meta.env.VITE_ADVICE_RELAY_URL,
    token: async () => (await client.auth.getSession()).data.session?.access_token ?? null,
    registry: new SupabasePushSubscriptionRegistry(client),
  });

  return {
    session,
    auth,
    household,
    connection,
    share,
    createHouseholdServices(membership: Membership): Services {
      const repository = new SupabaseChecklistRepository(api, membership.householdId, { lifecycle });
      const stampRepository = new SupabaseStampRepository(stampApi, membership.householdId, { lifecycle });
      const settingsRepository = new SupabaseAdviceSettingsRepository(adviceApi, membership.householdId, { lifecycle });
      const infoRepository = new SupabaseInfoRepository(infoApi, membership.householdId, { lifecycle });
      const backupStore = new SupabaseBackupStore(backupApi, membership.householdId, {
        checklists: repository,
        info: infoRepository,
        settings: settingsRepository,
        stamps: stampRepository,
      });
      const serial = new SerialExecutor();
      const settingsSerial = new SerialExecutor();
      const member = new FixedCurrentMemberProvider(membership.member.id);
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
        // スタンプ帳は世帯で1冊（design.md 5.15）
        stamps: new StampService(stampRepository, clock),
        // 登録情報・設定・アドバイスは世帯で共有（design-advice.md 2.6）
        advice: createAdviceServices({
          repository: new SupabaseAdviceRepository(adviceApi, membership.householdId, { lifecycle }),
          settingsRepository,
          settingsSerial,
          infoRepository,
          clock,
          ids,
          member,
          weather: options.weather,
          holidays: options.holidays,
        }),
        shared: { membership, household, auth, session, connection, share, push },
      };
    },
  };
}
