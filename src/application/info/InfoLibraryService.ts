import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';

/** 管理画面（S8・S10）用: 一覧・参照・削除・購読。夫婦のどちらでも使える（design-advice.md 1.2） */
export class InfoLibraryService {
  constructor(private readonly repository: InfoRepository) {}

  load(): Promise<InfoLibrary> {
    return this.repository.load();
  }

  /** 資料を削除する（項目も）。無くてもエラーにしない */
  delete(sourceId: string): Promise<void> {
    return this.repository.deleteSource(sourceId);
  }

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }
}
