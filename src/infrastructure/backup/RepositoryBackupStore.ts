import type { AdviceSettingsRepository } from '../../application/advice/AdviceSettingsRepository';
import type { BackupContents, BackupStore } from '../../application/backup/BackupContents';
import type { StampRepository } from '../../application/stamps/StampRepository';
import type { ChecklistRepository } from '../../domain/checklist/ChecklistRepository';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import type { StampBook } from '../../domain/stamps/StampBook';

/** 復元のために、全資料を置き換えられる登録情報の保存先（ローカルモードの実装だけが持つ） */
export interface ReplaceableInfoRepository extends InfoRepository {
  replaceAll(items: readonly InfoSourceEntry[]): Promise<void>;
}

/** 復元のために、スタンプをまとめて足せる保存先（ローカルモードの実装だけが持つ） */
export interface MergeableStampRepository extends StampRepository {
  /** 今ある日はそのまま、無い日だけ足す */
  mergeAll(book: StampBook): Promise<void>;
}

export interface BackupRepositories {
  checklists: ChecklistRepository;
  info: ReplaceableInfoRepository;
  settings: AdviceSettingsRepository;
  stamps: MergeableStampRepository;
}

/**
 * ローカルモードのバックアップ（design.md 5.21）。保存先は4つのキーに分かれているので、
 * 途中で書けなくなったら（容量超過など）、書いた分を逆の順に元へ戻す
 */
export class RepositoryBackupStore implements BackupStore {
  constructor(
    private readonly repos: BackupRepositories,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  async load(): Promise<BackupContents> {
    return {
      checklists: await this.repos.checklists.findAll(),
      sources: (await this.repos.info.load()).items,
      settings: await this.repos.settings.load(),
      stamps: await this.repos.stamps.load(),
    };
  }

  async restore(contents: BackupContents): Promise<void> {
    const { checklists, info, settings, stamps } = this.repos;
    // 元に戻すための今の内容。新しい形式のデータがあれば、ここで NewerDataVersionError になり何も書かない
    const before = await this.load();
    const undo: (() => Promise<void>)[] = [];
    try {
      if (contents.sources !== null) {
        await info.replaceAll(contents.sources);
        undo.push(() => info.replaceAll(before.sources ?? []));
      }
      if (contents.settings !== null) {
        await settings.save(contents.settings);
        undo.push(() => settings.save(before.settings!));
      }
      await checklists.replaceAll([...contents.checklists]);
      undo.push(() => checklists.replaceAll([...before.checklists]));
      // 足すだけで元に戻せないので最後に書く
      if (contents.stamps !== null) await stamps.mergeAll(contents.stamps);
    } catch (e) {
      // 逆の順なら、どの時点も書けていた内容の組み合わせなので容量は足りる
      for (const step of undo.reverse()) {
        try {
          await step();
        } catch (undoError) {
          this.logger.warn('[mochimono-check] 復元を途中でやめましたが、元に戻せないデータがありました', undoError);
        }
      }
      throw e;
    }
  }
}
