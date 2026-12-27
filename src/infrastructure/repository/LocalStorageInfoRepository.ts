import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import type { Clock } from '../../domain/shared/Clock';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { ReplaceableInfoRepository } from '../backup/RepositoryBackupStore';
import { InfoMapper } from '../serialization/info/InfoMapper';
import { SystemClock } from '../SystemClock';
import { CORRUPTED_KEY_PREFIX, type StorageEventSource, type StorageLike } from './LocalStorageChecklistRepository';
import { LocalStorageKeyStore } from './LocalStorageKeyStore';

export const INFO_STORAGE_KEY = 'mochimono-check:info:v1';
/** 壊れた登録情報の退避先キーの接頭辞（後ろに ISO 8601 のタイムスタンプ） */
export const INFO_CORRUPTED_KEY_PREFIX = `${CORRUPTED_KEY_PREFIX}info:`;

export interface LocalStorageInfoRepositoryOptions {
  eventSource?: StorageEventSource;
  /** 古い資料の整理と退避キーのタイムスタンプ用 */
  clock?: Clock;
  logger?: Pick<Console, 'warn'>;
}

/**
 * ローカルモードの登録情報（design-advice.md 2.2）。全資料を1つのキーに JSON で保存する（書き込みが原子的）。
 * 壊れた資料は読み飛ばし、元の生データは `mochimono-check:corrupted:info:<timestamp>` に退避してから
 * 読めた資料だけで書き直す（既存のリストと同じ考え方。退避できなければ書き換えない）。
 * 保存のたびに、対象期間の終わりが 13か月より前の資料を消す
 */
export class LocalStorageInfoRepository implements ReplaceableInfoRepository {
  private readonly store: LocalStorageKeyStore;
  private readonly clock: Clock;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(
    private readonly storage: StorageLike,
    options: LocalStorageInfoRepositoryOptions = {},
  ) {
    this.store = new LocalStorageKeyStore(storage, INFO_STORAGE_KEY, options.eventSource);
    this.clock = options.clock ?? new SystemClock();
    this.logger = options.logger ?? console;
  }

  async load(): Promise<InfoLibrary> {
    return this.read();
  }

  async saveSource(entry: InfoSourceEntry): Promise<void> {
    this.write(this.read().withEntry(entry));
  }

  async deleteSource(sourceId: string): Promise<void> {
    const library = this.read();
    if (library.find(sourceId) === null) return;
    this.write(library.withoutSource(sourceId));
  }

  async replaceAll(items: readonly InfoSourceEntry[]): Promise<void> {
    // 新しい形式のデータを上書きしないよう、先に読んで確かめる
    this.read();
    this.write(InfoLibrary.of(items));
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }

  private write(library: InfoLibrary): void {
    const kept = library.withoutExpired(LocalDate.fromDate(this.clock.now()));
    this.store.write(InfoMapper.toRoot(kept.items));
  }

  private read(): InfoLibrary {
    let raws: unknown[] | null;
    try {
      raws = this.store.read((raw) => InfoMapper.rawSourcesFromRoot(raw));
    } catch (e) {
      if (e instanceof NewerDataVersionError) throw e;
      this.handleCorruption([], [e]);
      return InfoLibrary.empty();
    }
    const items: InfoSourceEntry[] = [];
    const errors: unknown[] = [];
    const seen = new Set<string>();
    (raws ?? []).forEach((raw, i) => {
      try {
        const item = InfoMapper.fromDto(raw, `sources[${i}]`);
        if (seen.has(item.id)) throw new Error(`sources[${i}] の ID が重複しています（${item.id}）`);
        seen.add(item.id);
        items.push(item);
      } catch (e) {
        errors.push(e);
      }
    });
    const library = InfoLibrary.of(items);
    if (errors.length > 0) this.handleCorruption(items, errors);
    return library;
  }

  /** 生データを退避し、退避できたら読めた資料だけで書き直す */
  private handleCorruption(valid: readonly InfoSourceEntry[], errors: readonly unknown[]): void {
    const message = `[mochimono-check] 登録情報の一部が壊れていたため読み飛ばしました（${errors.length}件）`;
    const raw = this.storage.getItem(INFO_STORAGE_KEY);
    if (raw === null) return;
    let backupKey: string;
    try {
      backupKey = this.nextCorruptedKey();
      this.storage.setItem(backupKey, raw);
    } catch (e) {
      this.logger.warn(`${message}。元のデータを退避できなかったため、保存データはそのままにします`, errors, e);
      return;
    }
    this.logger.warn(`${message}。元のデータは ${backupKey} に退避しました`, errors);
    try {
      // 通知はしない（読み込みの途中のため）
      this.storage.setItem(INFO_STORAGE_KEY, JSON.stringify(InfoMapper.toRoot(valid)));
    } catch (e) {
      this.logger.warn('[mochimono-check] 登録情報を書き直せませんでした', e);
    }
  }

  private nextCorruptedKey(): string {
    const base = `${INFO_CORRUPTED_KEY_PREFIX}${this.clock.now().toISOString()}`;
    let key = base;
    for (let n = 1; this.storage.getItem(key) !== null; n++) key = `${base}-${n}`;
    return key;
  }
}
