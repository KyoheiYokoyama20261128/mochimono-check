import { OfflineError } from '../../application/errors';
import type { HouseholdId } from '../../domain/household/Member';
import { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { toAppError, toRemoteCallError } from './errors';
import type { InfoRemoteApi } from './InfoRemoteApi';
import { RemoteChangeNotifier } from './RemoteChangeNotifier';
import { SupabaseInfoRowMapper } from './SupabaseInfoRowMapper';

export { SupabaseInfoRowMapper } from './SupabaseInfoRowMapper';

export interface SupabaseInfoRepositoryOptions {
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  coalesceMs?: number;
  closeDelayMs?: number;
}

const isNetwork = (e: unknown) => e instanceof OfflineError || toRemoteCallError(e).kind === 'network';

/**
 * 共有モードの登録情報（世帯で共有。資料単位の後勝ち）。読み込みは select、書き込みは RPC。
 * 通信できないときは最後に読み込んだ一覧を返す（design-advice.md 5.5 オフライン）
 */
export class SupabaseInfoRepository implements InfoRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;
  private cached: InfoLibrary | null = null;

  constructor(
    private readonly api: InfoRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseInfoRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier(
      (h) => api.subscribeSources(householdId, h, (id) => this.cached?.find(id) != null),
      options,
    );
  }

  async load(): Promise<InfoLibrary> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchSources(this.householdId);
    } catch (e) {
      if (isNetwork(e) && this.cached !== null) return this.cached;
      throw toAppError(e, 'read');
    }
    const items: InfoSourceEntry[] = [];
    rows.forEach((row, i) => {
      try {
        items.push(SupabaseInfoRowMapper.fromRow(row, `info_sources[${i}]`));
      } catch (e) {
        // 読めない資料は読み飛ばす（サーバーのデータは消さない）
        this.logger.warn('[mochimono-check] 読めない資料を読み飛ばしました', e);
      }
    });
    this.cached = InfoLibrary.of(items);
    return this.cached;
  }

  async saveSource(entry: InfoSourceEntry): Promise<void> {
    const { source, entries } = SupabaseInfoRowMapper.toPayload(entry);
    try {
      await this.api.saveSource(source, entries);
    } catch (e) {
      throw toAppError(e, 'write');
    }
    this.cached = this.cached?.withEntry(entry) ?? null;
    this.notifier.notifyLocal();
  }

  async deleteSource(sourceId: string): Promise<void> {
    try {
      await this.api.deleteSource(sourceId);
    } catch (e) {
      throw toAppError(e, 'write');
    }
    this.cached = this.cached?.withoutSource(sourceId) ?? null;
    this.notifier.notifyLocal();
  }

  /** バックアップの復元（SupabaseBackupStore）で資料が全部置き換わった。手元の内容を入れ替えて通知する（リスナーが読み直す） */
  adoptRestored(items: readonly InfoSourceEntry[]): void {
    this.cached = InfoLibrary.of(items);
    this.notifier.notifyLocal();
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }
}
