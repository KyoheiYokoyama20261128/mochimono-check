import type { Clock } from '../domain/shared/Clock';
import { summarizeBackup, type BackupContents, type BackupSerializer, type BackupStore, type BackupSummary } from './backup/BackupContents';
import { SerialExecutor } from './SerialExecutor';

/** バックアップファイルを読み込めなかった（JSON・形式・内容の不正）。データは何も変更されていない */
export class BackupImportError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('バックアップファイルを読み込めませんでした。ファイルが壊れているか、形式が違います', options);
    this.name = 'BackupImportError';
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** mochimono-check-backup-YYYYMMDD-HHmm.json（端末ローカルの日時） */
export function backupFileName(now: Date): string {
  const date = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const time = `${pad2(now.getHours())}${pad2(now.getMinutes())}`;
  return `mochimono-check-backup-${date}-${time}.json`;
}

/**
 * バックアップの書き出し・読み込み（design.md 5.21。リスト・登録した資料・設定・スタンプ）。
 * JSON 形式の変換は BackupSerializer、保存先をまたぐ読み書きは BackupStore として受け取る
 * （application から infrastructure を直接 import できないため）。
 * 書き出し・置き換えは ChecklistService・AdviceSettingsService と共有の SerialExecutor で実行する（design.md 2.3・5.21）。
 */
export class BackupService {
  constructor(
    private readonly store: BackupStore,
    private readonly clock: Clock,
    private readonly serializer: BackupSerializer,
    /** ChecklistService と同じインスタンスを渡す（実行中の消し込みが復元の後に保存されないように） */
    private readonly serial: SerialExecutor = new SerialExecutor(),
    /** AdviceSettingsService と同じインスタンスを渡す（設定の保存の途中で書き出し・復元をしないように） */
    private readonly settingsSerial: SerialExecutor = new SerialExecutor(),
  ) {}

  /** 全部を1つの JSON 文字列にする */
  async exportAll(): Promise<{ fileName: string; json: string }> {
    const now = this.clock.now();
    const contents = await this.exclusively(() => this.store.load());
    return { fileName: backupFileName(now), json: this.serializer.serialize(contents, now) };
  }

  /** JSON 文字列を検証して、何が入っているかを返す（何も変更しない）。不正なら BackupImportError */
  inspect(json: string): BackupSummary {
    return summarizeBackup(this.parse(json));
  }

  /**
   * JSON 文字列を検証し、リスト・資料・設定を置き換える（スタンプは足すだけ。ファイルに無い部分は変えない）。
   * 検証に失敗したら何も変更せず BackupImportError
   */
  async importReplacingAll(json: string): Promise<BackupSummary> {
    const contents = this.parse(json);
    // 実行中・受付済みの変更が終わってから置き換える（後から古い内容で上書きされないように）
    await this.exclusively(() => this.store.restore(contents));
    return summarizeBackup(contents);
  }

  /** リスト・設定の、実行中・受付済みの変更が終わってから実行する（設定の変更の中からリストの変更は呼ばないので、待ち合いにはならない） */
  private exclusively<T>(task: () => Promise<T>): Promise<T> {
    return this.serial.run(() => this.settingsSerial.run(task));
  }

  private parse(json: string): BackupContents {
    try {
      return this.serializer.deserialize(json);
    } catch (e) {
      throw new BackupImportError({ cause: e });
    }
  }
}
