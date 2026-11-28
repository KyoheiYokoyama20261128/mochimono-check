import type { ChecklistSerializer } from '../../application/ChecklistSerializer';
import type { Checklist } from '../../domain/checklist/Checklist';
import { ChecklistMapper } from './ChecklistMapper';
import { CorruptDataError } from './errors';

/** バックアップファイル用。localStorage と同じ形式・同じ移行処理を使い、1件でも不正なら全体を拒否する */
export class JsonChecklistSerializer implements ChecklistSerializer {
  serialize(checklists: readonly Checklist[], exportedAt: Date): string {
    return JSON.stringify(ChecklistMapper.toStorageRoot(checklists, exportedAt), null, 2);
  }

  deserialize(json: string): Checklist[] {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch (e) {
      throw new CorruptDataError('JSON として読み込めません', { cause: e });
    }
    const checklists = ChecklistMapper.rawChecklistsFromRoot(raw).map((dto, i) =>
      ChecklistMapper.fromDto(dto, `checklists[${i}]`),
    );
    const ids = new Set(checklists.map((c) => c.id));
    if (ids.size !== checklists.length) throw new CorruptDataError('リストの ID が重複しています');
    return checklists;
  }
}
