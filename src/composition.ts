import type { HolidayCalendar } from './application/advice/HolidayCalendar';
import type { WeatherGateway } from './application/advice/WeatherGateway';
import { BackupService } from './application/BackupService';
import type { DeviceUiStateStore } from './application/DeviceUiState';
import type { PrepTimerStore } from './application/PrepTimerStore';
import { StampService } from './application/stamps/StampService';
import type { ParadeMotionPreferenceStore } from './application/ParadeMotionPreference';
import type { SkyPreferenceStore } from './application/SkyPreference';
import { ChecklistService } from './application/ChecklistService';
import type { ConnectionStatusSource } from './application/ConnectionStatus';
import type { Membership } from './application/household/HouseholdGateway';
import type { LocalUploadStateStore } from './application/household/LocalUploadStateStore';
import { SerialExecutor } from './application/SerialExecutor';
import type { AuthService } from './application/auth/AuthService';
import type { HouseholdService } from './application/household/HouseholdService';
import type { SharedSessionController } from './application/SharedSessionController';
import type { SoundPlayer, SoundPreferenceStore } from './application/SoundFeedback';
import { NO_CURRENT_MEMBER } from './application/CurrentMemberProvider';
import { createAdviceServices, type AdviceServices } from './compositionAdvice';
import { ADVICE_RETENTION_DAYS } from './config/adviceDefaults';
import type { ResumeEventSource } from './infrastructure/BrowserLifecycle';
import type { ChecklistRepository } from './domain/checklist/ChecklistRepository';
import type { Clock } from './domain/shared/Clock';
import type { IdGenerator } from './domain/shared/IdGenerator';
import { BrowserBackupFileGateway, type BackupFileGateway } from './infrastructure/backup/BackupFileGateway';
import { InMemoryAdviceRepository, InMemoryAdviceSettingsRepository } from './infrastructure/repository/InMemoryAdviceRepository';
import { InMemoryInfoRepository } from './infrastructure/repository/InMemoryInfoRepository';
import { LocalStorageAdviceRepository } from './infrastructure/repository/LocalStorageAdviceRepository';
import { LocalStorageInfoRepository } from './infrastructure/repository/LocalStorageInfoRepository';
import { LocalStorageAdviceSettingsRepository } from './infrastructure/repository/LocalStorageAdviceSettingsRepository';
import {
  LocalStorageChecklistRepository,
  type StorageEventSource,
  type StorageLike,
} from './infrastructure/repository/LocalStorageChecklistRepository';
import { JsonBackupSerializer } from './infrastructure/serialization/JsonBackupSerializer';
import { RepositoryBackupStore } from './infrastructure/backup/RepositoryBackupStore';
import { InMemoryStampRepository } from './infrastructure/repository/InMemoryStampRepository';
import { LocalStorageStampRepository } from './infrastructure/repository/LocalStorageStampRepository';
import { LocalDeviceUiStateStore } from './infrastructure/device/LocalDeviceUiStateStore';
import { LocalPrepTimerStore } from './infrastructure/device/LocalPrepTimerStore';
import { LocalParadeMotionPreferenceStore } from './infrastructure/motion/LocalParadeMotionPreferenceStore';
import { LocalSkyPreferenceStore } from './infrastructure/motion/LocalSkyPreferenceStore';
import { LocalSoundPreferenceStore, type SoundPreferenceStorageLike } from './infrastructure/sound/LocalSoundPreferenceStore';
import { browserAudioEnvironment, WebAudioSoundPlayer } from './infrastructure/sound/WebAudioSoundPlayer';
import type { PushService } from './application/push/PushService';
import type { SupabaseConfig } from './infrastructure/supabase/config';
import { SystemClock } from './infrastructure/SystemClock';
import { BrowserTextShareGateway, type TextShareGateway } from './infrastructure/TextShareGateway';
import { UuidGenerator } from './infrastructure/UuidGenerator';

export interface Services {
  checklistService: ChecklistService;
  backupService: BackupService;
  /** UI が「今日／昨日」の表示に使う現在時刻（テスト・開発で固定できるように） */
  clock: Clock;
  /** バックアップファイルの保存・選択（ブラウザ依存） */
  backupFiles: BackupFileGateway;
  /** 効果音（design.md 4.6）。両モードで同じ。設定は端末ごと */
  sound: SoundServices;
  /** 電車パレードの表示・視差効果を減らす設定でも走らせるか（端末ごと。design-advice.md 5.3） */
  parade: ParadeMotionPreferenceStore;
  /** 空模様の表示・視差効果を減らす設定でも動かすか（端末ごと。design-advice.md 5.3a） */
  sky: SkyPreferenceStore;
  /** 端末ごとの画面の状態（スキップの案内・子どもモードで表示中か。design.md 5.13・5.14） */
  device: DeviceUiStateStore;
  /** 子どもモードのしたくタイマー（端末ごと。design.md 5.19） */
  prepTimer: PrepTimerStore;
  /** 文章のコピー・共有シート（リストを文章で送る。design.md 5.8）。両モードで同じ（共有モードは SharedServices.share と同じもの） */
  share: TextShareGateway;
  /** スタンプ帳（design.md 5.15）。ローカルモードは localStorage、共有モードは世帯で1冊 */
  stamps: StampService;
  /** 明日のアドバイス（design-advice.md 1.5）。ローカルモードは localStorage、共有モードは世帯ごと */
  advice: AdviceServices;
  /** 共有モードのときだけ。UI はこの有無で共有モードの表示（誰が・世帯・ログアウトなど）を出し分ける */
  shared?: SharedServices;
}

/** 効果音のプレーヤーと ON/OFF（design.md 4.6） */
export interface SoundServices {
  player: SoundPlayer;
  preference: SoundPreferenceStore;
}

/** 共有モードで所属が決まったあとに UI が使うもの（design.md 9.10） */
export interface SharedServices {
  /** サービスを作ったときの所属（表示名の最新は session の状態か household.listMembers で読む） */
  membership: Membership;
  household: HouseholdService;
  auth: AuthService;
  session: SharedSessionController;
  connection: ConnectionStatusSource;
  share: TextShareGateway;
  /** 通知（design.md 5.17）。この端末で受け取るか・試しに送る・相手に準備OKを知らせる */
  push: PushService;
}

/** 起動時の構成。Supabase の設定が無ければローカルモード（第1段階と同じ） */
export type AppRuntime = { mode: 'local'; services: Services } | { mode: 'shared'; shared: SharedRuntime };

export interface SharedRuntime {
  session: SharedSessionController;
  auth: AuthService;
  household: HouseholdService;
  connection: ConnectionStatusSource;
  share: TextShareGateway;
  /** 所属が決まったら、その世帯用のサービスを作る（呼ぶたびに新しいリポジトリを作るので、UI は所属ごとに1回だけ呼ぶ） */
  createHouseholdServices(membership: Membership): Services;
}

export interface CreateServicesOptions {
  /** 既定は LocalStorageChecklistRepository（window.localStorage） */
  repository?: ChecklistRepository;
  storage?: StorageLike;
  eventSource?: StorageEventSource;
  clock?: Clock;
  ids?: IdGenerator;
  backupFiles?: BackupFileGateway;
  /** 既定は WebAudioSoundPlayer ＋ LocalSoundPreferenceStore（storage か window.localStorage） */
  sound?: SoundServices;
  /** 天気の取得先（既定は Open-Meteo。テストでは偽物を渡す） */
  weather?: WeatherGateway;
  /** 祝日の一覧（既定は holidays-jp。テストでは偽物か null を渡す。Q-A44） */
  holidays?: HolidayCalendar | null;
  /** 文章のコピー・共有シート（既定はブラウザの実装） */
  share?: TextShareGateway;
}

export interface CreateAppRuntimeOptions extends CreateServicesOptions {
  /** main.tsx で readSupabaseConfig(import.meta.env) を渡す。null ならローカルモード */
  supabase: SupabaseConfig | null;
  /** 以下は共有モードの差し替え用（テスト）。既定はブラウザの実装 */
  lifecycle?: ResumeEventSource;
  connection?: ConnectionStatusSource;
  uploadState?: LocalUploadStateStore;
}

/**
 * 依存の組み立て（composition root）。リポジトリ実装の差し替えはここだけで行う。
 * ローカルモード（第1段階）の組み立て。共有モードは createAppRuntime が SupabaseChecklistRepository で組み立てる。
 */
export function createServices(options: CreateServicesOptions = {}): Services {
  const clock = options.clock ?? new SystemClock();
  const ids = options.ids ?? new UuidGenerator();
  const repository = options.repository ?? createLocalRepository(options, clock);
  // 変更操作（消し込み・編集・復元）はサービスをまたいで1つずつ実行する（design.md 2.3）
  const serial = new SerialExecutor();
  const settingsSerial = new SerialExecutor();
  const stores = createLocalStores(options, clock);
  const backupStore = new RepositoryBackupStore({ checklists: repository, info: stores.info, settings: stores.settings, stamps: stores.stamps });
  return {
    checklistService: new ChecklistService(repository, clock, ids, serial),
    backupService: new BackupService(backupStore, clock, new JsonBackupSerializer(), serial, settingsSerial),
    clock,
    backupFiles: options.backupFiles ?? new BrowserBackupFileGateway(),
    sound: options.sound ?? createSoundServices(options.storage ?? browserLocalStorage()),
    parade: new LocalParadeMotionPreferenceStore(options.storage ?? browserLocalStorage()),
    sky: new LocalSkyPreferenceStore(options.storage ?? browserLocalStorage()),
    device: new LocalDeviceUiStateStore(options.storage ?? browserLocalStorage()),
    prepTimer: new LocalPrepTimerStore(options.storage ?? browserLocalStorage()),
    share: options.share ?? createBrowserTextShareGateway(),
    stamps: new StampService(stores.stamps, clock),
    advice: createAdviceServices({
      repository: stores.advices,
      settingsRepository: stores.settings,
      settingsSerial,
      infoRepository: stores.info,
      clock,
      ids,
      member: NO_CURRENT_MEMBER,
      weather: options.weather,
      holidays: options.holidays,
    }),
  };
}

/**
 * ローカルモードの、リスト以外の保存先（端末ごと。既存のリストとは別のキー。design.md 5.15・design-advice.md 2.1）。
 * localStorage が使えない環境（テストなど）ではメモリに持つ
 */
function createLocalStores(options: CreateServicesOptions, clock: Clock) {
  const storage = options.storage ?? browserLocalStorage();
  const eventSource = options.eventSource ?? (typeof window === 'undefined' ? undefined : window);
  if (storage === null) {
    return {
      stamps: new InMemoryStampRepository(),
      advices: new InMemoryAdviceRepository(),
      settings: new InMemoryAdviceSettingsRepository(),
      info: new InMemoryInfoRepository(),
    };
  }
  return {
    stamps: new LocalStorageStampRepository(storage, { eventSource }),
    advices: new LocalStorageAdviceRepository(storage, { eventSource, retentionDays: ADVICE_RETENTION_DAYS }),
    settings: new LocalStorageAdviceSettingsRepository(storage, { eventSource }),
    info: new LocalStorageInfoRepository(storage, { eventSource, clock }),
  };
}

/** 準備OKの音声ファイル（public/sounds/junbi-ok.mp3。GitHub Pages では /mochimono-check/ の下） */
const READY_SAMPLE_URL = `${import.meta.env.BASE_URL}sounds/junbi-ok.mp3`;

/** 効果音の組み立て（design.md 4.6）。共有モードでも同じ（所属が変わっても作り直さない） */
export function createSoundServices(storage: SoundPreferenceStorageLike | null): SoundServices {
  const preference = new LocalSoundPreferenceStore(storage);
  const player = new WebAudioSoundPlayer(preference, browserAudioEnvironment(), { readySampleUrl: READY_SAMPLE_URL });
  return { player, preference };
}

/** ブラウザの共有シート・クリップボード。navigator が無い環境（テスト）では、どちらも使えないものとして作る */
export function createBrowserTextShareGateway(): TextShareGateway {
  return new BrowserTextShareGateway(typeof navigator === 'undefined' ? {} : navigator);
}

/** window.localStorage。使えない環境（テスト・アクセスが拒否された）では null */
export function browserLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function createLocalRepository(options: CreateServicesOptions, clock: Clock): LocalStorageChecklistRepository {
  return new LocalStorageChecklistRepository(options.storage ?? window.localStorage, {
    eventSource: options.eventSource ?? window,
    clock,
  });
}

/**
 * 起動時の構成を決める（design.md 9.10）。
 * - supabase が null → ローカルモード。createServices(options) そのもの（第1段階と完全に同じ）
 * - supabase がある → 共有モード（compositionShared.ts）。supabase-js を含むので動的 import で別のチャンクにし、
 *   ローカルモードでは読み込まない。ログイン・所属の確認は session.start() で始める（main.tsx が呼ぶ）
 * ここでは通信しない（Supabase クライアントを作るだけ）。
 */
export async function createAppRuntime(options: CreateAppRuntimeOptions): Promise<AppRuntime> {
  if (options.supabase === null) return { mode: 'local', services: createServices(options) };
  const { createSharedRuntime } = await import('./compositionShared');
  return { mode: 'shared', shared: createSharedRuntime({ ...options, supabase: options.supabase }) };
}
