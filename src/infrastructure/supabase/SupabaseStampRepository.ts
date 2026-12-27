import type { StampRepository } from '../../application/stamps/StampRepository';
import { OfflineError } from '../../application/errors';
import type { HouseholdId } from '../../domain/household/Member';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook, type Stamp } from '../../domain/stamps/StampBook';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { CorruptDataError } from '../serialization/errors';
import { isRecord, parseDate } from '../serialization/fieldReaders';
import { stampDayFromRaw } from '../serialization/stamps/StampMapper';
import { toAppError, toRemoteCallError } from './errors';
import { RemoteChangeNotifier } from './RemoteChangeNotifier';
import type { StampRemoteApi } from './StampRemoteApi';

export interface SupabaseStampRepositoryOptions {
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  coalesceMs?: number;
  closeDelayMs?: number;
}

/** household_stamps の行 → Stamp（不正なら CorruptDataError） */
export function stampFromRow(row: unknown, path = 'household_stamps'): Stamp {
  if (!isRecord(row)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return { day: stampDayFromRaw(row.day, `${path}.day`), stampedAt: parseDate(row, 'stamped_at', path) };
}

const isNetwork = (e: unknown) => e instanceof OfflineError || toRemoteCallError(e).kind === 'network';

/**
 * 共有モードのスタンプ帳（世帯で1冊。design.md 5.15）。読み込みは select、書き込みは RPC add_stamp だけ。
 * 読めない行は読み飛ばす。通信できなければ最後に読んだ帳面を返す
 */
export class SupabaseStampRepository implements StampRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;
  private cached: StampBook | null = null;

  constructor(
    private readonly api: StampRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseStampRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier((h) => api.subscribeStamps(householdId, h), options);
  }

  async load(): Promise<StampBook> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchStamps(this.householdId);
    } catch (e) {
      if (isNetwork(e) && this.cached !== null) return this.cached;
      throw toAppError(e, 'read');
    }
    const stamps: Stamp[] = [];
    for (const row of rows) {
      try {
        stamps.push(stampFromRow(row));
      } catch (e) {
        this.logger.warn('[mochimono-check] 読めないスタンプを読み飛ばしました', e);
      }
    }
    this.cached = StampBook.of(stamps);
    return this.cached;
  }

  async addIfAbsent(day: LocalDate): Promise<StampBook> {
    let row: unknown;
    try {
      row = await this.api.addStamp(day.toString());
    } catch (e) {
      throw toAppError(e, 'write');
    }
    // 保存した行（相手が先に押していればその行）を足す。全体はこのあと通知で読み直す
    let book = this.cached ?? StampBook.empty();
    try {
      const stamp = stampFromRow(row);
      book = book.withStamp(stamp.day, stamp.stampedAt);
    } catch (e) {
      this.logger.warn('[mochimono-check] add_stamp の応答が読めません', e);
    }
    this.cached = book;
    this.notifier.notifyLocal();
    return book;
  }

  /** バックアップの復元（SupabaseBackupStore）でスタンプが足された。手元の帳面にも足して通知する（リスナーが読み直す） */
  adoptRestored(book: StampBook): void {
    this.cached = (this.cached ?? StampBook.empty()).merge(book);
    this.notifier.notifyLocal();
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }
}
