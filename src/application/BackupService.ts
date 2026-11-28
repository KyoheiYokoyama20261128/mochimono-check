import type { Checklist } from '../domain/checklist/Checklist';
import type { ChecklistRepository } from '../domain/checklist/ChecklistRepository';
import type { Clock } from '../domain/shared/Clock';
import type { ChecklistSerializer } from './ChecklistSerializer';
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
 * バックアップの書き出し・読み込み。
 * JSON 形式の変換は ChecklistSerializer として受け取る（application から infrastructure の Mapper を直接 import できないため）。
 * 全置き換えは ChecklistService と共有の SerialExecutor で実行する（design.md 2.3）。
 */
export class BackupService {
  constructor(
    private readonly repo: ChecklistRepository,
    private readonly clock: Clock,
    private readonly serializer: ChecklistSerializer,
    /** ChecklistService と同じインスタンスを渡す（実行中の消し込みが復元の後に保存されないように） */
    private readonly serial: SerialExecutor = new SerialExecutor(),
  ) {}

  /** 全リストを保存形式（5章）と同じJSON文字列にする */
  async exportAll(): Promise<{ fileName: string; json: string }> {
    const now = this.clock.now();
    const checklists = await this.repo.findAll();
    return { fileName: backupFileName(now), json: this.serializer.serialize(checklists, now) };
  }

  /** JSON文字列を検証し、全リストを置き換える。検証に失敗したら何も変更せず BackupImportError */
  async importReplacingAll(json: string): Promise<{ checklistCount: number }> {
    const checklists = this.parse(json);
    // 実行中・受付済みの変更が終わってから置き換える（後から古い内容で上書きされないように）
    await this.serial.run(() => this.repo.replaceAll(checklists));
    return { checklistCount: checklists.length };
  }

  private parse(json: string): Checklist[] {
    try {
      return this.serializer.deserialize(json);
    } catch (e) {
      throw new BackupImportError({ cause: e });
    }
  }
}
