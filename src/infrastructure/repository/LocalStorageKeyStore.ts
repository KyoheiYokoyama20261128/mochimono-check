import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { CorruptDataError, NewerSchemaVersionError } from '../serialization/errors';
import type { StorageEventLike, StorageEventSource, StorageLike } from './LocalStorageChecklistRepository';

/**
 * localStorage の1つのキーを JSON で読み書きし、変更（自分の書き込み・別タブ）を通知する。
 * 追加機能（登録情報・アドバイス・設定）の各リポジトリが使う
 */
export class LocalStorageKeyStore {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: StorageLike,
    readonly key: string,
    private readonly eventSource?: StorageEventSource,
  ) {}

  /**
   * 読んで decode する。キーが無ければ null。
   * JSON が壊れていれば CorruptDataError、新しい形式なら NewerDataVersionError（decode が投げた NewerSchemaVersionError を変換）
   */
  read<T>(decode: (raw: unknown) => T): T | null {
    const text = this.storage.getItem(this.key);
    if (text === null) return null;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw new CorruptDataError(`${this.key} が JSON ではありません`, { cause: e });
    }
    try {
      return decode(raw);
    } catch (e) {
      if (e instanceof NewerSchemaVersionError) throw new NewerDataVersionError(e.schemaVersion, { cause: e });
      throw e;
    }
  }

  write(value: unknown): void {
    this.storage.setItem(this.key, JSON.stringify(value));
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    if (this.listeners.size === 0) this.eventSource?.addEventListener('storage', this.onStorage);
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) this.eventSource?.removeEventListener('storage', this.onStorage);
    };
  }

  private readonly onStorage = (event: StorageEventLike): void => {
    if (event.key !== null && event.key !== this.key) return;
    if (event.storageArea !== undefined && event.storageArea !== null && event.storageArea !== this.storage) return;
    this.emit();
  };

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
