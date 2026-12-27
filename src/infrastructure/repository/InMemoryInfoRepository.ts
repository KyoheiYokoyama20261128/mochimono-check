import { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import type { ReplaceableInfoRepository } from '../backup/RepositoryBackupStore';

/** テスト用・保存先が無いとき用: メモリに持つ登録情報 */
export class InMemoryInfoRepository implements ReplaceableInfoRepository {
  library: InfoLibrary;
  private readonly listeners = new Set<() => void>();

  constructor(items: readonly InfoSourceEntry[] = []) {
    this.library = InfoLibrary.of(items);
  }

  async load(): Promise<InfoLibrary> {
    return this.library;
  }
  async saveSource(entry: InfoSourceEntry): Promise<void> {
    this.library = this.library.withEntry(entry);
    this.emit();
  }
  async deleteSource(sourceId: string): Promise<void> {
    if (this.library.find(sourceId) === null) return;
    this.library = this.library.withoutSource(sourceId);
    this.emit();
  }
  async replaceAll(items: readonly InfoSourceEntry[]): Promise<void> {
    this.library = InfoLibrary.of(items);
    this.emit();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
