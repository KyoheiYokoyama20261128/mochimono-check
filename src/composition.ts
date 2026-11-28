import { BackupService } from './application/BackupService';
import { ChecklistService } from './application/ChecklistService';
import type { ConnectionStatusSource } from './application/ConnectionStatus';
import type { Membership } from './application/household/HouseholdGateway';
import type { LocalUploadStateStore } from './application/household/LocalUploadStateStore';
import { SerialExecutor } from './application/SerialExecutor';
import type { AuthService } from './application/auth/AuthService';
import type { HouseholdService } from './application/household/HouseholdService';
import type { SharedSessionController } from './application/SharedSessionController';
import type { ResumeEventSource } from './infrastructure/BrowserLifecycle';
import type { ChecklistRepository } from './domain/checklist/ChecklistRepository';
import type { Clock } from './domain/shared/Clock';
import type { IdGenerator } from './domain/shared/IdGenerator';
import { BrowserBackupFileGateway, type BackupFileGateway } from './infrastructure/backup/BackupFileGateway';
import {
  LocalStorageChecklistRepository,
  type StorageEventSource,
  type StorageLike,
} from './infrastructure/repository/LocalStorageChecklistRepository';
import { JsonChecklistSerializer } from './infrastructure/serialization/JsonChecklistSerializer';
import type { SupabaseConfig } from './infrastructure/supabase/config';
import { SystemClock } from './infrastructure/SystemClock';
import type { TextShareGateway } from './infrastructure/TextShareGateway';
import { UuidGenerator } from './infrastructure/UuidGenerator';

export interface Services {
  checklistService: ChecklistService;
  backupService: BackupService;
  /** UI が「今日／昨日」の表示に使う現在時刻（テスト・開発で固定できるように） */
  clock: Clock;
  /** バックアップファイルの保存・選択（ブラウザ依存） */
  backupFiles: BackupFileGateway;
  /** 共有モードのときだけ。UI はこの有無で共有モードの表示（誰が・世帯・ログアウトなど）を出し分ける */
  shared?: SharedServices;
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
}

export interface CreateAppRuntimeOptions extends CreateServicesOptions {
  /** main.tsx で readSupabaseConfig(import.meta.env) を渡す。null ならローカルモード */
  supabase: SupabaseConfig | null;
  /** 以下は共有モードの差し替え用（テスト）。既定はブラウザの実装 */
  lifecycle?: ResumeEventSource;
  connection?: ConnectionStatusSource;
  share?: TextShareGateway;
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
  return {
    checklistService: new ChecklistService(repository, clock, ids, serial),
    backupService: new BackupService(repository, clock, new JsonChecklistSerializer(), serial),
    clock,
    backupFiles: options.backupFiles ?? new BrowserBackupFileGateway(),
  };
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
