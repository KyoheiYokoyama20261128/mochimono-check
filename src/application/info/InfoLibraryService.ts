import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { InfoRepository } from '../../domain/info/InfoRepository';

/** 資料を消したときに、資料ごとの「使うリスト」の設定も消す相手（AdviceSettingsService） */
export interface SourceSettingsCleaner {
  forgetSource(sourceId: string): Promise<void>;
}

/** 管理画面（S8・S10）用: 一覧・参照・削除・購読。夫婦のどちらでも使える（design-advice.md 1.2） */
export class InfoLibraryService {
  constructor(
    private readonly repository: InfoRepository,
    private readonly settings: SourceSettingsCleaner | null = null,
  ) {}

  load(): Promise<InfoLibrary> {
    return this.repository.load();
  }

  /**
   * 資料を削除する（項目も）。無くてもエラーにしない。
   * あわせて資料ごとの「使うリスト」の設定も消す（失敗しても残るだけで害は無いので、削除は成功とする）
   */
  async delete(sourceId: string): Promise<void> {
    await this.repository.deleteSource(sourceId);
    await this.settings?.forgetSource(sourceId).catch(() => undefined);
  }

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }
}
