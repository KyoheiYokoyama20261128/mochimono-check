import type { AdviceSettingsRepository } from '../../application/advice/AdviceSettingsRepository';
import { OfflineError } from '../../application/errors';
import { RegenerationLimitError, type Advice } from '../../domain/advice/Advice';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { HouseholdId } from '../../domain/household/Member';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { ResumeEventSource } from '../BrowserLifecycle';
import type { AdviceRemoteApi } from './AdviceRemoteApi';
import { remoteErrorCode, toAppError, toRemoteCallError } from './errors';
import { RemoteChangeNotifier } from './RemoteChangeNotifier';
import { SupabaseAdviceRowMapper } from './SupabaseAdviceRowMapper';

export { SupabaseAdviceRowMapper };

export interface SupabaseAdviceRepositoryOptions {
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  coalesceMs?: number;
  closeDelayMs?: number;
}

const isNetwork = (e: unknown) => e instanceof OfflineError || toRemoteCallError(e).kind === 'network';

/** 共有モードのアドバイス（世帯でリスト・日付ごとに1件）。読み込みは select、書き込みは RPC */
export class SupabaseAdviceRepository implements AdviceRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(
    private readonly api: AdviceRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseAdviceRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier((h) => api.subscribeAdvices(householdId, h), options);
  }

  async find(checklistId: string, date: LocalDate): Promise<Advice | null> {
    let row: unknown;
    try {
      row = await this.api.fetchAdvice(this.householdId, checklistId, date.toString());
    } catch (e) {
      throw toAppError(e, 'read');
    }
    return row === null ? null : this.parse(row);
  }

  async findByDate(date: LocalDate): Promise<Advice[]> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchAdvicesByDate(this.householdId, date.toString());
    } catch (e) {
      throw toAppError(e, 'read');
    }
    return rows.map((r) => this.parse(r)).filter((a): a is Advice => a !== null);
  }

  async saveIfAbsent(advice: Advice): Promise<Advice> {
    let row: unknown;
    try {
      row = await this.api.saveDailyAdvice(SupabaseAdviceRowMapper.toPayload(advice));
    } catch (e) {
      throw toAppError(e, 'write', { checklistId: advice.checklistId });
    }
    this.notifier.notifyLocal();
    return this.parse(row) ?? advice;
  }

  async replace(advice: Advice, limit: number): Promise<Advice> {
    let row: unknown;
    try {
      row = await this.api.regenerateDailyAdvice(SupabaseAdviceRowMapper.toPayload(advice));
    } catch (e) {
      const r = isNetwork(e) ? null : toRemoteCallError(e);
      if (r !== null && remoteErrorCode(r) === 'regeneration_limit') throw new RegenerationLimitError(limit);
      throw toAppError(e, 'write', { checklistId: advice.checklistId });
    }
    this.notifier.notifyLocal();
    const stored = this.parse(row);
    if (stored === null) throw toAppError(new Error('regenerate_daily_advice の応答が不正です'), 'write');
    return stored;
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }

  /** 読めない行は読み飛ばす（サーバーのデータは消さない） */
  private parse(row: unknown): Advice | null {
    try {
      return SupabaseAdviceRowMapper.fromRow(row);
    } catch (e) {
      this.logger.warn('[mochimono-check] 読めないアドバイスを読み飛ばしました', e);
      return null;
    }
  }
}

/** 共有モードのアドバイスの設定（世帯で1つ。後勝ち）。通信できなければ最後に読んだ設定を返す */
export class SupabaseAdviceSettingsRepository implements AdviceSettingsRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;
  private cached: AdviceSettings | null = null;

  constructor(
    private readonly api: AdviceRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseAdviceRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier((h) => api.subscribeSettings(householdId, h), options);
  }

  async load(): Promise<AdviceSettings> {
    let row: unknown;
    try {
      row = await this.api.fetchSettings(this.householdId);
    } catch (e) {
      if (isNetwork(e) && this.cached !== null) return this.cached;
      throw toAppError(e, 'read');
    }
    let settings = AdviceSettings.defaults();
    if (row !== null) {
      try {
        settings = SupabaseAdviceRowMapper.settingsFromRow(row);
      } catch (e) {
        this.logger.warn('[mochimono-check] アドバイスの設定が読めないため、既定の設定を使います', e);
      }
    }
    this.cached = settings;
    return settings;
  }

  async save(settings: AdviceSettings): Promise<void> {
    let row: unknown;
    try {
      row = await this.api.saveSettings(SupabaseAdviceRowMapper.settingsToPayload(settings));
    } catch (e) {
      throw toAppError(e, 'write');
    }
    try {
      this.cached = SupabaseAdviceRowMapper.settingsFromRow(row);
    } catch {
      this.cached = settings;
    }
    this.notifier.notifyLocal();
  }

  /** バックアップの復元（SupabaseBackupStore）で設定が置き換わった。手元の設定を入れ替えて通知する（リスナーが読み直す） */
  adoptRestored(settings: AdviceSettings): void {
    this.cached = settings;
    this.notifier.notifyLocal();
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }
}
