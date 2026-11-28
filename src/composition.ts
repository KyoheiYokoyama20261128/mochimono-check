import { BackupService } from './application/BackupService';
import { ChecklistService } from './application/ChecklistService';
import { SerialExecutor } from './application/SerialExecutor';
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
import { SystemClock } from './infrastructure/SystemClock';
import { UuidGenerator } from './infrastructure/UuidGenerator';

export interface Services {
  checklistService: ChecklistService;
  backupService: BackupService;
  /** UI が「今日／昨日」の表示に使う現在時刻（テスト・開発で固定できるように） */
  clock: Clock;
  /** バックアップファイルの保存・選択（ブラウザ依存） */
  backupFiles: BackupFileGateway;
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

/**
 * 依存の組み立て（composition root）。リポジトリ実装の差し替えはここだけで行う。
 * 第2段階では repository を SupabaseChecklistRepository に替える。
 */
export function createServices(options: CreateServicesOptions = {}): Services {
  const clock = options.clock ?? new SystemClock();
  const ids = options.ids ?? new UuidGenerator();
  const repository =
    options.repository ??
    new LocalStorageChecklistRepository(options.storage ?? window.localStorage, {
      eventSource: options.eventSource ?? window,
      clock,
    });
  // 変更操作（消し込み・編集・復元）はサービスをまたいで1つずつ実行する（design.md 2.3）
  const serial = new SerialExecutor();
  return {
    checklistService: new ChecklistService(repository, clock, ids, serial),
    backupService: new BackupService(repository, clock, new JsonChecklistSerializer(), serial),
    clock,
    backupFiles: options.backupFiles ?? new BrowserBackupFileGateway(),
  };
}
