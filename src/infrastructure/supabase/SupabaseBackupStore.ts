import type { BackupContents, BackupStore } from '../../application/backup/BackupContents';
import type { HouseholdId } from '../../domain/household/Member';
import type { BackupRemoteApi, RestoreBackupPayload } from './BackupRemoteApi';
import { toReplaceAllError } from './errors';
import type { SupabaseAdviceSettingsRepository } from './SupabaseAdviceRepository';
import { SupabaseAdviceRowMapper } from './SupabaseAdviceRowMapper';
import type { SupabaseChecklistRepository } from './SupabaseChecklistRepository';
import type { SupabaseInfoRepository } from './SupabaseInfoRepository';
import { SupabaseInfoRowMapper } from './SupabaseInfoRowMapper';
import { SupabaseRowMapper } from './SupabaseRowMapper';
import type { SupabaseStampRepository } from './SupabaseStampRepository';

export interface SupabaseBackupRepositories {
  checklists: SupabaseChecklistRepository;
  info: SupabaseInfoRepository;
  settings: SupabaseAdviceSettingsRepository;
  stamps: SupabaseStampRepository;
}

/**
 * 共有モードのバックアップ（design.md 5.21）。読み込みは各リポジトリ、復元は RPC restore_backup の1トランザクション。
 * 復元できたら、各リポジトリの手元の内容を入れ替えて通知する（画面は読み直す）
 */
export class SupabaseBackupStore implements BackupStore {
  constructor(
    private readonly api: BackupRemoteApi,
    private readonly householdId: HouseholdId,
    private readonly repos: SupabaseBackupRepositories,
  ) {}

  async load(): Promise<BackupContents> {
    const [checklists, library, settings, stamps] = await Promise.all([
      this.repos.checklists.findAll(),
      this.repos.info.load(),
      this.repos.settings.load(),
      this.repos.stamps.load(),
    ]);
    return { checklists, sources: library.items, settings, stamps };
  }

  async restore(contents: BackupContents): Promise<void> {
    try {
      await this.api.restoreBackup(this.toPayload(contents));
    } catch (e) {
      throw toReplaceAllError(e);
    }
    if (contents.sources !== null) this.repos.info.adoptRestored(contents.sources);
    if (contents.settings !== null) this.repos.settings.adoptRestored(contents.settings);
    if (contents.stamps !== null) this.repos.stamps.adoptRestored(contents.stamps);
    this.repos.checklists.adoptRestored(contents.checklists);
  }

  private toPayload(c: BackupContents): RestoreBackupPayload {
    return {
      checklists: c.checklists.map((x) => SupabaseRowMapper.toChecklistWithItemsRow(x, this.householdId)),
      ...(c.sources !== null && {
        info_sources: c.sources.map((x) => {
          const { source, entries } = SupabaseInfoRowMapper.toPayload(x);
          return { source: { ...source, created_by: x.source.createdBy, updated_by: x.source.updatedBy }, entries };
        }),
      }),
      ...(c.settings !== null && { settings: SupabaseAdviceRowMapper.settingsToPayload(c.settings) }),
      ...(c.stamps !== null && {
        stamps: c.stamps.stamps.map((s) => ({ day: s.day.toString(), stamped_at: s.stampedAt.toISOString() })),
      }),
    };
  }
}
