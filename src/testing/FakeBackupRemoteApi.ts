import type { BackupRemoteApi, RestoreBackupPayload } from '../infrastructure/supabase/BackupRemoteApi';
import type { FakeAdviceRemoteApi } from './FakeAdviceRemoteApi';
import type { FakeChecklistRemoteApi } from './FakeChecklistRemoteApi';
import type { FakeInfoRemoteApi } from './FakeInfoRemoteApi';
import type { FakeStampRemoteApi } from './FakeStampRemoteApi';

/** テスト用の BackupRemoteApi。restore_backup（design.md 5.21）の動きを、ほかの偽の API のメモリの行でまねる */
export class FakeBackupRemoteApi implements BackupRemoteApi {
  readonly payloads: RestoreBackupPayload[] = [];

  constructor(
    private readonly checklists: FakeChecklistRemoteApi,
    private readonly info: FakeInfoRemoteApi,
    private readonly advice: FakeAdviceRemoteApi,
    private readonly stamps: FakeStampRemoteApi,
  ) {}

  async restoreBackup(payload: RestoreBackupPayload): Promise<void> {
    this.payloads.push(payload);
    // 失敗（オフライン・他の世帯の ID）はここで起きるので、ほかは何も変わらない
    await this.checklists.replaceAll(payload.checklists);
    if (payload.info_sources !== undefined) {
      this.info.sources.clear();
      for (const { source, entries } of payload.info_sources) {
        this.info.sources.set(source.id, { ...source, info_entries: entries.map((e, position) => ({ ...e, position })) });
      }
    }
    if (payload.settings !== undefined) await this.advice.saveSettings(payload.settings);
    for (const s of payload.stamps ?? []) if (!this.stamps.rows.has(s.day)) this.stamps.rows.set(s.day, { ...s });
  }
}
