import type { BackupContents, BackupSerializer } from '../../application/backup/BackupContents';
import type { Checklist } from '../../domain/checklist/Checklist';
import type { InfoSourceEntry } from '../../domain/info/InfoSourceEntry';
import { AdviceMapper } from './advice/AdviceMapper';
import { ChecklistMapper } from './ChecklistMapper';
import { CorruptDataError } from './errors';
import { isRecord } from './fieldReaders';
import { InfoMapper } from './info/InfoMapper';
import { StampMapper } from './stamps/StampMapper';

/**
 * バックアップファイル（design.md 5.21）。リストの部分は localStorage と同じ形（根の schemaVersion はリストの形式の版）で、
 * 資料・設定・スタンプは、それぞれの localStorage のキーと同じ形を1つずつのキーに入れる（schemaVersion も別々に持つ）。
 * 移行処理も保存と同じものを使う。キーが無ければ「入っていない」（null）、あって不正なら全体を拒否する
 */
export class JsonBackupSerializer implements BackupSerializer {
  serialize(contents: BackupContents, exportedAt: Date): string {
    const root = {
      ...ChecklistMapper.toStorageRoot(contents.checklists, exportedAt),
      ...(contents.sources !== null && { info: InfoMapper.toRoot(contents.sources) }),
      ...(contents.settings !== null && { adviceSettings: AdviceMapper.settingsToDto(contents.settings) }),
      ...(contents.stamps !== null && { stamps: StampMapper.toRoot(contents.stamps) }),
    };
    return JSON.stringify(root, null, 2);
  }

  deserialize(json: string): BackupContents {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch (e) {
      throw new CorruptDataError('JSON として読み込めません', { cause: e });
    }
    const checklists = readChecklists(raw);
    // readChecklists が根の形を確かめているので、ここでは必ずオブジェクト
    const root = isRecord(raw) ? raw : {};
    return {
      checklists,
      sources: root.info === undefined ? null : readSources(root.info),
      settings: root.adviceSettings === undefined ? null : AdviceMapper.settingsFromRoot(root.adviceSettings),
      stamps: root.stamps === undefined ? null : StampMapper.fromRoot(root.stamps),
    };
  }
}

function readChecklists(raw: unknown): Checklist[] {
  const checklists = ChecklistMapper.rawChecklistsFromRoot(raw).map((dto, i) => ChecklistMapper.fromDto(dto, `checklists[${i}]`));
  requireUnique(checklists.map((c) => c.id), 'リスト');
  return checklists;
}

function readSources(raw: unknown): InfoSourceEntry[] {
  const sources = InfoMapper.rawSourcesFromRoot(raw).map((dto, i) => InfoMapper.fromDto(dto, `info.sources[${i}]`));
  requireUnique(sources.map((s) => s.id), '資料');
  requireUnique(sources.flatMap((s) => s.entries.map((e) => e.id)), '資料の項目');
  return sources;
}

function requireUnique(ids: readonly string[], label: string): void {
  if (new Set(ids).size !== ids.length) throw new CorruptDataError(`${label}の ID が重複しています`);
}
