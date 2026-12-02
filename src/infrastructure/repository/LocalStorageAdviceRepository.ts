import type { Advice } from '../../domain/advice/Advice';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { AdviceMapper } from '../serialization/advice/AdviceMapper';
import { LocalStorageKeyStore } from './LocalStorageKeyStore';
import type { StorageEventSource, StorageLike } from './LocalStorageChecklistRepository';

export const ADVICE_STORAGE_KEY = 'mochimono-check:advice:v1';

export interface LocalStorageAdviceRepositoryOptions {
  eventSource?: StorageEventSource;
  /** 保持日数（保存のたびに、保存する日付よりこの日数より前のものを消す）。既定 14 */
  retentionDays?: number;
  logger?: Pick<Console, 'warn'>;
}

/**
 * ローカルモードのアドバイス（design-advice.md 2.4）。全件を1つのキーに JSON で保存する。
 * 壊れた行は読み飛ばし（次の保存で消える）、壊れた JSON は空として扱う（アドバイスは作り直せるため退避しない）
 */
export class LocalStorageAdviceRepository implements AdviceRepository {
  private readonly store: LocalStorageKeyStore;
  private readonly retentionDays: number;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(storage: StorageLike, options: LocalStorageAdviceRepositoryOptions = {}) {
    this.store = new LocalStorageKeyStore(storage, ADVICE_STORAGE_KEY, options.eventSource);
    this.retentionDays = options.retentionDays ?? 14;
    this.logger = options.logger ?? console;
  }

  async find(checklistId: string, date: LocalDate): Promise<Advice | null> {
    return this.load().find((a) => a.checklistId === checklistId && a.date.equals(date)) ?? null;
  }

  async findByDate(date: LocalDate): Promise<Advice[]> {
    return this.load().filter((a) => a.date.equals(date));
  }

  async saveIfAbsent(advice: Advice): Promise<Advice> {
    const all = this.load();
    const existing = all.find((a) => same(a, advice));
    if (existing) return existing;
    this.write([...all, advice], advice.date);
    return advice;
  }

  async replace(advice: Advice, limit: number): Promise<Advice> {
    const all = this.load();
    const existing = all.find((a) => same(a, advice)) ?? null;
    const next = advice.asRegenerationOf(existing, limit);
    this.write([...all.filter((a) => !same(a, advice)), next], advice.date);
    return next;
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }

  private write(advices: readonly Advice[], reference: LocalDate): void {
    const oldest = reference.plusDays(-this.retentionDays);
    this.store.write(AdviceMapper.toRoot(advices.filter((a) => a.date.compareTo(oldest) >= 0)));
  }

  private load(): Advice[] {
    let raws: unknown[] | null;
    try {
      raws = this.store.read((raw) => AdviceMapper.rawAdvicesFromRoot(raw));
    } catch (e) {
      if (e instanceof NewerDataVersionError) throw e;
      this.logger.warn('[mochimono-check] アドバイスの保存データが読めないため、空として扱います', e);
      return [];
    }
    const out: Advice[] = [];
    (raws ?? []).forEach((raw, i) => {
      try {
        out.push(AdviceMapper.fromDto(raw, `advices[${i}]`));
      } catch (e) {
        this.logger.warn('[mochimono-check] 読めないアドバイスを読み飛ばしました', e);
      }
    });
    return out;
  }
}

const same = (a: Advice, b: Advice) => a.checklistId === b.checklistId && a.date.equals(b.date);
